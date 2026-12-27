import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { cancelOrder, confirmReceived, decideRefund, reportProblem } from "@/server/orders/customer";
import { acceptOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { refundOrder } from "@/server/admin/service";
import { startPayoutSetup } from "@/server/payments/service";
import { split } from "@/server/payments/split";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { leaveReview } from "@/server/reviews/service";
import { disputeEvent, signedEvent } from "./fake-stripe";
import { bought, emails, monthLater, openShop, order } from "./shop";
import { drain, maker, user, visitor } from "./world";

const stripe = openShop();

describe("cancelling and refunds", () => {
  it("refunds everything when the customer cancels before printing", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await cancelOrder(o.id, v);
    await drain();
    expect((await order()).status).toBe("refunded");
    const [call] = stripe.made(/^\/v1\/refunds$/);
    expect(call.body.amount).toBe(String(o.totalCents));
    expect((await db.select().from(schema.payments)).find((p) => p.status === "refunded")?.refundedCents).toBe(o.totalCents);
    expect(await emails()).toEqual(expect.arrayContaining(["order-cancelled", "refund-paid", "maker-order-withdrawn"]));
    expect((await db.select().from(schema.assignments))[0].status).toBe("withdrawn");
  });

  it("will not let a customer cancel once printing has started", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await expect(cancelOrder(o.id, v)).rejects.toThrow(/Printing has started/);
  });

  it("holds the maker's money while a problem is open, then pays their share after a part refund", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const staff = await user("Ada Admin", "admin");
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Australia Post", trackingNumber: null });
    await reportProblem(o.id, v, { problem: "The quality is not good enough", detail: "One corner lifted." });
    await expect(confirmReceived(o.id, v)).rejects.toThrow(/open problem/);
    await db.execute(sql`insert into jobs (id, kind, payload) values (gen_random_uuid(), 'order.auto-complete', jsonb_build_object('orderId', ${o.id}::text))`);
    await drain();
    expect((await order()).status).toBe("dispatched"); // the timer respects the open problem
    const [r] = await db.select().from(schema.refunds);
    const half = Math.floor(o.totalCents / 2);
    await decideRefund(staff.id, r.id, { approve: true, amountCents: half, note: "Half back for the lifted corner." });
    await drain();
    await confirmReceived(o.id, v);
    await drain();
    const [t] = await db.select().from(schema.transfers);
    const earned = o.totalCents - o.platformFeeCents;
    expect(t.amountCents).toBe(Math.round((earned * (o.totalCents - half)) / o.totalCents));
    expect((await order()).status).toBe("completed");
  });

  it("waits for Stripe when a refund is not instant", async () => {
    await maker("Coburg Prints", "coburg vic");
    stripe.refundStatus = "pending";
    const { v, o } = await bought(stripe);
    await cancelOrder(o.id, v);
    await drain();
    expect((await order()).status).toBe("cancelled");
    const [r] = await db.select().from(schema.refunds);
    expect(r.status).toBe("processing");
    const ev = signedEvent("refund.updated", { id: r.providerRefundId, object: "refund", status: "succeeded" });
    await acceptStripeEvent(ev.payload, ev.signature);
    await drain();
    expect((await order()).status).toBe("refunded");
  });

  it("takes money back from the maker when a paid order is refunded, and blocks payouts during a dispute", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const staff = await user("Ada Admin", "admin");
    await startPayoutSetup(a.user, "/maker/payouts");
    const [acct] = await db.select().from(schema.payoutAccounts);
    await db.update(schema.payoutAccounts).set({ transfersActive: true });
    stripe.accounts.set(acct.providerAccountId, { transfers: "active", payouts: "active" });
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Sendle", trackingNumber: "S1" });
    const [p] = (await db.select().from(schema.payments)).filter((x) => x.status === "succeeded");
    const opened = disputeEvent(stripe, "created", "needs_response", o, p.paymentIntentId!);
    await acceptStripeEvent(opened.payload, opened.signature);
    await drain();
    await expect(confirmReceived(o.id, v)).rejects.toThrow(/open problem/);
    const won = disputeEvent(stripe, "closed", "won", o, p.paymentIntentId!);
    await acceptStripeEvent(won.payload, won.signature);
    await drain();
    await confirmReceived(o.id, v);
    await drain();
    expect((await db.select().from(schema.transfers))[0].status).toBe("paid");
    await reportProblem(o.id, v, { problem: "It arrived broken", detail: "" });
    const [r] = await db.select().from(schema.refunds);
    await decideRefund(staff.id, r.id, { approve: true, amountCents: o.totalCents, note: "" });
    await drain();
    expect((await db.select().from(schema.transfers))[0].status).toBe("reversed");
    expect(stripe.made(/reversals$/)[0].body.amount).toBe(String(o.totalCents - o.platformFeeCents));
  });

  it("finishes an order nobody confirmed, once the delivery window has passed", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Australia Post", trackingNumber: "X1" });
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.kind, "order.auto-complete"));
    expect(job.runAt.getTime()).toBeGreaterThan(Date.parse(`${o.arriveTo}T00:00:00Z`));
    await monthLater(o.id);
    await drain({ hurry: ["order.auto-complete"] });
    expect((await order()).status).toBe("completed");
  });
});

describe("reviews", () => {
  it("allows one review, only after the order is finished, and only by the buyer", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe);
    await expect(leaveReview(v, o.code, { rating: 5, body: "Great" })).rejects.toThrow(/once it has arrived/);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Other", trackingNumber: null });
    await confirmReceived(o.id, v);
    await expect(leaveReview(visitor(), o.code, { rating: 1, body: "" })).rejects.toThrow(/could not find/);
    await leaveReview(v, o.code, { rating: 4, body: "Clean print, fits well." });
    await expect(leaveReview(v, o.code, { rating: 5, body: "Again" })).rejects.toThrow(/already reviewed/);
    const [m] = await db.select().from(schema.makers).where(eq(schema.makers.id, a.id));
    expect([m.ratingSum, m.ratingCount]).toEqual([4, 1]);
    expect((await db.select().from(schema.reviews))[0].authorName).toBe("Sam N.");
  });

  it("is enforced by the database too, whatever the code does", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    const forged = db.insert(schema.reviews).values({ orderId: o.id, makerId: a.id, rating: 5, authorName: "Nobody" });
    await expect(forged.then(() => "stored", (e) => String(e.cause ?? e))).resolves.toMatch(/not finished/);
  });

  it("keeps history append-only", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought(stripe);
    await expect(db.update(schema.orderEvents).set({ message: "rewritten" }).then(() => "changed", (e) => String(e.cause ?? e))).resolves.toMatch(/append-only/);
  });

  it("takes the right share back each time when an order is part refunded twice", async () => {
    const a = await paidMaker();
    const staff = { id: (await user("Ada Admin", "admin")).id, role: "admin" as const };
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await expect(refundOrder(staff, o.id, 300, "Wrong shade of blue.")).rejects.toThrow(/still move to another maker/);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Sendle", trackingNumber: "S1" });
    await confirmReceived(o.id, v);
    await drain();
    const start = split(o, 0);
    expect((await db.select().from(schema.transfers))[0]).toMatchObject({ status: "paid", amountCents: start.providerCents, commissionCents: start.commissionCents });
    for (const cents of [300, 500]) {
      await refundOrder(staff, o.id, cents, "Another mark on the lid.");
      await drain();
    }
    const now = split(o, 800), taken = stripe.made(/reversals$/).map((c) => Number(c.body.amount));
    expect((await db.select().from(schema.transfers))[0]).toMatchObject({ status: "paid", amountCents: now.providerCents, commissionCents: now.commissionCents });
    expect(taken).toHaveLength(2);
    expect(taken[0] + taken[1]).toBe(start.providerCents - now.providerCents);
  });

  it("refunds once when staff press again because the answer never came", async () => {
    const a = await paidMaker(), staff = { id: (await user("Ada Admin", "admin")).id, role: "admin" as const }, { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Sendle", trackingNumber: "S1" });
    await confirmReceived(o.id, v);
    await drain();
    const give = async (cents: number, again: boolean) => { await refundOrder(staff, o.id, cents, "A mark on the lid.", again); await drain(); };
    await give(300, false);
    await give(300, true);
    expect((await db.select().from(schema.refunds)).map((r) => r.amountCents)).toEqual([300]);
    // Another amount is another refund, and so is the same one on purpose.
    await give(200, true);
    await give(300, false);
    expect((await db.select().from(schema.refunds)).map((r) => r.amountCents).sort()).toEqual([200, 300, 300]);
  });

  it("takes back the difference when a refund settles while the maker is being paid", async () => {
    const a = await paidMaker();
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Sendle", trackingNumber: "S1" });
    await confirmReceived(o.id, v);
    const [t] = await db.select().from(schema.transfers);
    stripe.onTransfer = () => db.update(schema.transfers).set({ amountCents: t.amountCents - 250 }).where(eq(schema.transfers.id, t.id));
    await drain();
    expect(stripe.made(/reversals$/).map((c) => c.body.amount)).toEqual(["250"]);
    expect((await db.select().from(schema.transfers))[0]).toMatchObject({ status: "paid", amountCents: t.amountCents - 250 });
  });
});

/** A maker who can already receive money. */
async function paidMaker() {
  const a = await maker("Coburg Prints", "coburg vic");
  await startPayoutSetup(a.user, "/maker/payouts");
  const [acct] = await db.select().from(schema.payoutAccounts);
  await db.update(schema.payoutAccounts).set({ transfersActive: true });
  stripe.accounts.set(acct.providerAccountId, { transfers: "active", payouts: "active" });
  return a;
}
