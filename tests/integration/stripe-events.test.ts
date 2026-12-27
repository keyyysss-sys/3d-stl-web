import { SIGNED_BY } from "./settings";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { news } from "@/server/account";
import { mismatches } from "@/server/admin/desk";
import { db, schema } from "@/server/db";
import { resetEnvForTests } from "@/server/env";
import type { Viewer } from "@/server/files/service";
import { checkoutQuotes } from "@/server/orders/checkout";
import { confirmReceived, reportProblem } from "@/server/orders/customer";
import { acceptOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { askIfPaid, startPayoutSetup } from "@/server/payments/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { tick } from "@/server/jobs/schedule";
import { disputeEvent, refundEvent, signedEvent } from "./fake-stripe";
import { bought, contact, emails, home, openShop, order, priced } from "./shop";
import { drain, maker, pay, visitor } from "./world";

const stripe = openShop();
const say = async (ev: ReturnType<typeof signedEvent>) => {
  expect(await acceptStripeEvent(ev.payload, ev.signature)).toBe("stored");
  await drain();
};
const payment = async () => (await db.select().from(schema.payments)).find((p) => p.paymentIntentId)!;

/** One payment for two prints. */
async function bagOfTwo(v: Viewer) {
  const a = await priced(v), b = await priced(v, { quantity: 2 });
  // One maker posts both together, so the postage is only paid once.
  await checkoutQuotes(v, { quoteIds: [a.id, b.id], contact, shipTo: home, agreedTotalCents: a.price!.totalCents + b.price!.itemsCents });
  await pay(stripe, (await order()).checkoutId);
  await drain();
  const orders = await db.select().from(schema.orders);
  return { one: orders.find((o) => o.quoteId === a.id)!, two: orders.find((o) => o.quoteId === b.id)! };
}

describe("payouts to a maker's bank", () => {
  async function withAccount() {
    const m = await maker("Coburg Prints", "coburg vic");
    await startPayoutSetup(m.user, "/maker/payouts");
    const [acct] = await db.select().from(schema.payoutAccounts);
    const tell = (type: string, status: string, failure_message: string | null = null) =>
      say(signedEvent(type, { id: "po_1", object: "payout", amount: 4200, status, arrival_date: Date.parse("2027-01-08") / 1000, failure_message }, { account: acct.providerAccountId, secret: SIGNED_BY.connect }));
    return { m, tell, row: async () => (await db.select().from(schema.payouts))[0] };
  }

  it("does not go back to an earlier step when an old message turns up late", async () => {
    const { tell, row } = await withAccount();
    await tell("payout.paid", "paid");
    await tell("payout.created", "pending");
    expect(await row()).toMatchObject({ status: "paid", amountCents: 4200, arrivalDate: "2027-01-08" });
  });

  it("tells the maker once when their bank sends the money back", async () => {
    const { m, tell, row } = await withAccount();
    await tell("payout.paid", "paid");
    await tell("payout.failed", "failed", "The account is closed.");
    await tell("payout.updated", "failed", "The account is closed.");
    expect(await row()).toMatchObject({ status: "failed", failureMessage: "The account is closed." });
    expect((await news(m.user.id)).filter((n) => /bank returned/.test(n.title))).toHaveLength(1);
    expect((await emails()).filter((k) => k === "payout-failed")).toHaveLength(1);
  });

  it("ignores accounts that are not ours", async () => {
    const { row } = await withAccount();
    await say(signedEvent("payout.paid", { id: "po_9", object: "payout", amount: 1, status: "paid", arrival_date: 0 }, { account: "acct_stranger", secret: SIGNED_BY.connect }));
    expect(await row()).toBeUndefined();
  });
});

describe("a message that never comes", () => {
  /** The customer has paid on Stripe's page, and Stripe's message about it does not reach us. */
  async function paidInSilence(v = visitor()) {
    await maker("Coburg Prints", "coburg vic");
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const o = await order(), session = [...stripe.sessions.values()].at(-1)!;
    session.status = "complete";
    const runOut = () => db.update(schema.checkouts).set({ expiresAt: new Date(Date.now() - 20 * 60_000) });
    return { o, session, runOut };
  }

  it("is made up for as soon as the customer is back from paying", async () => {
    const { o, session } = await paidInSilence();
    expect(await askIfPaid(o.checkoutId)).toBe("paid");
    await drain();
    expect((await order()).status).toBe("finding_maker");
    expect(await payment()).toMatchObject({ status: "succeeded", paymentIntentId: session.id.replace("cs_", "pi_"), chargeId: session.id.replace("cs_", "ch_") });
    // The message turns up after all.
    await pay(stripe, o.checkoutId);
    await drain();
    expect((await emails()).filter((k) => k === "order-paid")).toHaveLength(1);
  });

  it("is made up for when the page runs out, for a customer who never came back, and staff hear of it", async () => {
    process.env.SUPPORT_EMAIL = "help@example.test";
    resetEnvForTests();
    try {
      const { runOut } = await paidInSilence();
      await runOut();
      await tick();
      expect((await order()).status).toBe("finding_maker");
      const [told] = await db.select().from(schema.emails).where(eq(schema.emails.kind, "staff-payment"));
      expect(told.subject).toMatch(/messages/);
    } finally {
      delete process.env.SUPPORT_EMAIL;
      resetEnvForTests();
    }
  });

  it("does not count money that is still on its way", async () => {
    const { o, session, runOut } = await paidInSilence();
    session.unpaid = true;
    expect(await askIfPaid(o.checkoutId)).toBe("open");
    await runOut();
    await tick();
    expect((await order()).status).toBe("awaiting_payment");
  });

  it("goes to a person when it came and could not be handled", async () => {
    process.env.SUPPORT_EMAIL = "help@example.test";
    resetEnvForTests();
    try {
      const ev = signedEvent("checkout.session.completed", { id: "cs_lost", object: "checkout.session", payment_status: "paid", payment_intent: "pi_lost", amount_total: 100, metadata: { checkout_id: "gone" }, livemode: false });
      await acceptStripeEvent(ev.payload, ev.signature);
      await db.update(schema.jobs).set({ maxAttempts: 1 });
      await drain({ expectFailures: true });
      expect((await emails())).toContain("staff-payment");
    } finally {
      delete process.env.SUPPORT_EMAIL;
      resetEnvForTests();
    }
  });
});

describe("messages that are not about our money", () => {
  it("leaves alone what another product in the same Stripe account sold", async () => {
    await say(signedEvent("checkout.session.completed", { id: "cs_theirs", object: "checkout.session", payment_status: "paid", payment_intent: "pi_theirs", amount_total: 100, metadata: {}, livemode: false }));
    expect((await db.select().from(schema.webhookEvents))[0].processedAt).not.toBeNull();
  });

  it("does not take a test payout for a real one, or the other way round", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    await startPayoutSetup(m.user, "/maker/payouts");
    const [acct] = await db.select().from(schema.payoutAccounts);
    await say(signedEvent("payout.paid", { id: "po_other", object: "payout", amount: 4200, status: "paid", arrival_date: 0 }, { account: acct.providerAccountId, secret: SIGNED_BY.connect, live: true }));
    expect(await db.select().from(schema.payouts)).toEqual([]);
  });

  it("does not let a maker's own refunds in their own account touch an order", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe), { paymentIntentId } = await payment();
    await acceptOrder(m.user.id, o.id);
    const { payload } = refundEvent("refund.created", { id: "re_own", amount: o.totalCents, intent: paymentIntentId! });
    const ev = signedEvent("refund.created", JSON.parse(payload).data.object, { account: "acct_somebody", secret: SIGNED_BY.connect });
    await say(ev);
    expect((await order()).status).toBe("accepted");
  });
});

describe("disputes", () => {
  it("keeps the bank's final answer when an older message arrives after it", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe), { paymentIntentId } = await payment();
    const late = disputeEvent(stripe, "updated", "under_review", o, paymentIntentId!);
    await say(disputeEvent(stripe, "created", "needs_response", o, paymentIntentId!));
    await say(disputeEvent(stripe, "closed", "won", o, paymentIntentId!));
    await say(late);
    expect((await db.select().from(schema.disputes))[0].status).toBe("won");
  });

  it("tells the support inbox once, because silence loses", async () => {
    process.env.SUPPORT_EMAIL = "help@example.test";
    resetEnvForTests();
    try {
      await maker("Coburg Prints", "coburg vic");
      const { o } = await bought(stripe), { paymentIntentId } = await payment();
      await say(disputeEvent(stripe, "created", "needs_response", o, paymentIntentId!));
      await say(disputeEvent(stripe, "updated", "needs_response", o, paymentIntentId!));
      const sent = await db.select().from(schema.emails).where(eq(schema.emails.kind, "staff-dispute"));
      expect(sent.map((e) => e.toEmail)).toEqual(["help@example.test"]);
    } finally {
      delete process.env.SUPPORT_EMAIL;
      resetEnvForTests();
    }
  });
});

describe("a refund made by hand in Stripe's dashboard", () => {
  it("stops the job, and the maker is told instead of paid", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe), { paymentIntentId } = await payment();
    await acceptOrder(m.user.id, o.id);
    for (const type of ["refund.created", "refund.updated"]) await say(refundEvent(type, { id: "re_hand", amount: o.totalCents, intent: paymentIntentId! }));
    expect((await order()).status).toBe("refunded");
    expect((await db.select().from(schema.assignments))[0].status).toBe("withdrawn");
    expect(await payment()).toMatchObject({ status: "refunded", refundedCents: o.totalCents });
    expect(stripe.made(/^\/v1\/refunds$/)).toHaveLength(0); // the money has already gone back, so nothing is sent again
    expect((await news(m.user.id)).some((n) => /cancelled/.test(n.title))).toBe(true);
    expect(await mismatches()).toEqual([]);
  });

  it("answers the customer's open request, and leaves the maker their share of the rest", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe), { paymentIntentId } = await payment();
    await acceptOrder(m.user.id, o.id);
    await startPrinting(m.user.id, o.id);
    await markPosted(m.user.id, o.id, { carrier: "Australia Post", trackingNumber: "X1" });
    await reportProblem(o.id, v, { problem: "The quality is not good enough", detail: "" });
    await say(refundEvent("refund.created", { id: "re_part", amount: 500, intent: paymentIntentId! }));
    expect(await db.select().from(schema.refunds)).toEqual([expect.objectContaining({ status: "succeeded", amountCents: 500, requestedBy: "customer", providerRefundId: "re_part" })]);
    await confirmReceived(o.id, v);
    await drain();
    const [t] = await db.select().from(schema.transfers);
    expect(t.amountCents).toBe(Math.round(((o.totalCents - o.platformFeeCents) * (o.totalCents - 500)) / o.totalCents));
    expect(await mismatches()).toEqual([]);
  });

  it("finds the right order when one payment covered two, and asks staff when it cannot tell", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { one, two } = await bagOfTwo(visitor()), { paymentIntentId, amountCents } = await payment();
    expect(amountCents).toBe(one.totalCents + two.totalCents);
    expect(one.totalCents).not.toBe(two.totalCents);
    await say(refundEvent("refund.created", { id: "re_unclear", amount: 300, intent: paymentIntentId! }));
    expect((await db.select().from(schema.orders)).map((o) => o.status)).toEqual(["finding_maker", "finding_maker"]);
    expect(await mismatches()).toEqual([expect.objectContaining({ problem: expect.stringMatching(/not on any order/), detail: "re_unclear, 300 cents" })]);

    await say(refundEvent("refund.created", { id: "re_two", amount: two.totalCents, intent: paymentIntentId! }));
    const now = await db.select().from(schema.orders);
    expect(now.find((o) => o.id === two.id)!.status).toBe("refunded");
    expect(now.find((o) => o.id === one.id)!.status).toBe("finding_maker");
    expect((await payment()).status).toBe("partially_refunded");
  });
});
