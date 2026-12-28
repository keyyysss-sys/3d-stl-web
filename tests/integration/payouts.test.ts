import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as admin from "@/server/admin/service";
import { deadJobs, mismatches, moneyDesk } from "@/server/admin/desk";
import { asCsv, halves, paidPerQuarter } from "@/server/admin/earnings";
import { workload } from "@/server/admin/queries";
import { db, schema } from "@/server/db";
import { resetEnvForTests } from "@/server/env";
import { checkoutQuotes } from "@/server/orders/checkout";
import { confirmReceived, reportProblem } from "@/server/orders/customer";
import { acceptOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { earnings } from "@/server/orders/maker-view";
import { orderView } from "@/server/orders/view";
import { ourBalance, watchBalance } from "@/server/payments/balance";
import { payments } from "@/server/payments/driver";
import { startPayoutSetup, syncPayoutAccount } from "@/server/payments/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { disputeEvent, refundEvent, type signedEvent } from "./fake-stripe";
import { bought, contact, emails, home, openShop, order, priced } from "./shop";
import { drain, maker, pay, user, visitor } from "./world";

const stripe = openShop();
const transfer = async () => (await db.select().from(schema.transfers))[0];
const refundRow = async () => (await db.select().from(schema.refunds).orderBy(schema.refunds.createdAt)).at(-1)!;
const lastEvent = async (orderId: string) => (await db.select().from(schema.orderEvents).where(sql`order_id = ${orderId}`).orderBy(schema.orderEvents.createdAt)).at(-1)!;
const news = (userId: string) => db.select().from(schema.notifications).where(sql`user_id = ${userId}`);
const payment = async () => (await db.select().from(schema.payments)).find((p) => p.paymentIntentId)!;
const boss = async () => ({ id: (await user("Ada Admin", "admin")).id, role: "admin" as const });
const say = async (ev: ReturnType<typeof signedEvent>) => {
  await acceptStripeEvent(ev.payload, ev.signature);
  await drain();
};
/** An hour later: whatever failed is tried again. */
const again = () => drain({ hurry: ["payment.transfer", "payment.refund"] });
/** The Stripe library asks three times before it gives up on an answer. */
const NO_ANSWER = 3;

/** A maker who can already receive money. */
async function paidMaker() {
  const a = await maker("Coburg Prints", "coburg vic");
  await startPayoutSetup(a.user, "/maker/payouts");
  const [acct] = await db.select().from(schema.payoutAccounts);
  await db.update(schema.payoutAccounts).set({ transfersActive: true });
  stripe.accounts.set(acct.providerAccountId, { transfers: "active", payouts: "active" });
  return a;
}
/** A job done and confirmed, with the maker's money due but not sent. */
async function finished() {
  const a = await paidMaker(), { v, o } = await bought(stripe);
  await acceptOrder(a.user.id, o.id);
  await startPrinting(a.user.id, o.id);
  await markPosted(a.user.id, o.id, { carrier: "Sendle", trackingNumber: "S1" });
  await confirmReceived(o.id, v);
  return { a, v, o, share: o.totalCents - o.platformFeeCents };
}
function supportInbox() {
  process.env.SUPPORT_EMAIL = "help@example.test";
  resetEnvForTests();
}
afterEach(() => {
  delete process.env.SUPPORT_EMAIL;
  resetEnvForTests();
});

describe("paying a maker", () => {
  it("pays once our balance is big enough, instead of getting the old refusal back", async () => {
    supportInbox();
    const { share } = await finished();
    stripe.balance.available = 0;
    await drain({ expectFailures: true });
    expect((await transfer()).status).toBe("failed");
    expect(await emails()).toContain("staff-payment");
    stripe.balance.available = 100_000;
    await again();
    expect(await transfer()).toMatchObject({ status: "paid", amountCents: share });
    expect([...stripe.transfers.values()].map((t) => t.amount)).toEqual([share]);
  });

  it("does not pay twice when Stripe's answer is lost, even after Stripe has forgotten the request", async () => {
    await finished();
    stripe.lose = NO_ANSWER;
    await drain({ expectFailures: true });
    expect(stripe.transfers.size).toBe(1);
    expect((await transfer()).providerTransferId).toBeNull();
    stripe.forgetKeys();
    await again();
    expect([...stripe.transfers.keys()]).toEqual([(await transfer()).providerTransferId]);
    expect((await transfer()).status).toBe("paid");
  });

  it("tries again at once when staff ask, without waiting out the hour", async () => {
    const { o, share } = await finished(), staff = await boss();
    stripe.balance.available = 0;
    await drain({ expectFailures: true });
    expect((await moneyDesk()).owed).toMatchObject([{ code: o.code, t: { status: "failed", error: "You have insufficient available funds in your Stripe account." } }]);
    stripe.balance.available = 100_000;
    expect(await drain()).toEqual([]); // the next try is not due yet
    await admin.payAgain(staff, o.id);
    await drain();
    expect(await transfer()).toMatchObject({ status: "paid", sentCents: share, error: null });
  });

  it("takes the money back when it left without us hearing, and the customer was refunded in the meantime", async () => {
    const { o } = await finished();
    stripe.lose = NO_ANSWER;
    await drain({ expectFailures: true });
    await admin.refundOrder(await boss(), o.id, o.totalCents, "It arrived in pieces.");
    await again();
    expect((await order()).status).toBe("refunded");
    expect([...stripe.transfers.values()].map((t) => t.amount - t.amount_reversed)).toEqual([0]);
    expect(await transfer()).toMatchObject({ status: "reversed", amountCents: 0, sentCents: 0 });
  });

  it("looks again when their details come through while a payment is being held back for want of them", async () => {
    const { o, share } = await finished(), [acct] = await db.select().from(schema.payoutAccounts);
    await db.update(schema.payoutAccounts).set({ transfersActive: false });
    // One worker has looked, found no details, and is about to write that down. Another hears that they are finished.
    const [looking] = await db.update(schema.jobs).set({ status: "running", lockedAt: new Date() }).where(sql`kind = 'payment.transfer'`).returning();
    await syncPayoutAccount(acct.providerAccountId);
    await db.update(schema.transfers).set({ status: "blocked", blockedReason: "Payout details are not finished." });
    await db.update(schema.jobs).set({ status: "done", finishedAt: new Date() }).where(sql`id = ${looking.id}`);
    await drain();
    expect(await transfer()).toMatchObject({ orderId: o.id, status: "paid", sentCents: share });
    expect(stripe.transfers.size).toBe(1);
  });

  it("asks Stripe for an account again after someone corrects a name it refused", async () => {
    const who = await user("Bo");
    stripe.refuse = [{ path: /accounts$/, message: "That name is too short." }];
    await expect(startPayoutSetup(who, "/maker/payouts")).rejects.toThrow(/too short/);
    await expect(startPayoutSetup({ ...who, name: "Bo Tran" }, "/maker/payouts")).resolves.toMatch(/connect.stripe.test/);
  });
});

describe("taking a maker's share back", () => {
  it("keeps the customer's refund on record when Stripe will not take the share back yet", async () => {
    const { a, o, share } = await finished();
    await drain();
    const theirs = async () => (await earnings(a.user.id, "print")).paidCents;
    expect(await theirs()).toBe(share);
    stripe.refuse = [{ path: /reversals$/, message: "This account has too little to take back." }];
    await admin.refundOrder(await boss(), o.id, o.totalCents, "It arrived in pieces.");
    await drain({ expectFailures: true });
    expect((await order()).status).toBe("refunded");
    expect(await payment()).toMatchObject({ status: "refunded", refundedCents: o.totalCents });
    expect(await emails()).toContain("refund-paid");
    const [t] = stripe.transfers.values();
    expect(t.amount_reversed).toBe(0);
    expect((await moneyDesk()).over).toMatchObject([{ code: o.code, t: { sentCents: share, amountCents: 0, error: "This account has too little to take back." } }]);
    expect((await workload()).find((w) => w.kind === "takebacks")!.n).toBe(1);
    expect(await theirs(), "they still have it").toBe(share);
    await again();
    expect(t.amount_reversed).toBe(share);
    expect(await theirs()).toBe(0);
    expect((await moneyDesk()).over).toEqual([]);
    expect(await mismatches()).toEqual([]);
  });

  it("never takes too much when two jobs look at the same moment", async () => {
    await finished();
    await drain();
    const [t] = stripe.transfers.values(), take = (leaveCents: number) => payments()!.takeBack({ transferId: t.id, tries: 0, leaveCents });
    await Promise.allSettled([take(t.amount - 100), take(t.amount - 200)]);
    expect([100, 200]).toContain(t.amount_reversed);
    await take(t.amount - 200); // whichever was turned away comes back and sees what is left to do
    expect(t.amount_reversed).toBe(200);
  });

  it("takes it back from every order in a payment the bank reversed", async () => {
    const a = await paidMaker(), v = visitor();
    const one = await priced(v), two = await priced(v, { quantity: 2 });
    await checkoutQuotes(v, { quoteIds: [one.id, two.id], contact, shipTo: home, agreedTotalCents: one.price!.totalCents + two.price!.itemsCents });
    await pay(stripe, (await order()).checkoutId);
    await drain();
    const orders = await db.select().from(schema.orders);
    await acceptOrder(a.user.id, orders[0].id);
    await startPrinting(a.user.id, orders[0].id);
    await markPosted(a.user.id, orders[0].id, { carrier: "Sendle", trackingNumber: "S1" });
    for (const o of orders) await confirmReceived(o.id, v);
    await drain();
    expect(stripe.transfers.size).toBe(2);
    const p = await payment();
    await say(disputeEvent(stripe, "closed", "lost", { totalCents: p.amountCents }, p.paymentIntentId!));
    const [d] = await db.select().from(schema.disputes);
    await admin.decideDispute(await boss(), d.id, false, "Nobody could show it was delivered.");
    await drain();
    expect((await db.select().from(schema.orders)).map((o) => o.status)).toEqual(["refunded", "refunded"]);
    expect([...stripe.transfers.values()].map((t) => t.amount - t.amount_reversed)).toEqual([0, 0]);
  });
});

describe("refunding a customer", () => {
  /** Paid for, and nobody has started. */
  const refunding = async (part = false) => {
    const { o, v } = part ? await finished() : (await maker("Coburg Prints", "coburg vic"), await bought(stripe));
    if (part) await drain();
    const cents = part ? 500 : o.totalCents;
    await admin.refundOrder(await boss(), o.id, cents, "Our mistake.");
    /** What the customer's own page tells them about refunds. */
    const page = async () => (await orderView(v, o.code)).refunds.map((r) => `${r.status} ${r.amountCents}${r.byHand ? ", another way" : ""}`);
    return { o, cents, page };
  };

  it("does not refund twice when Stripe's answer is lost, even after Stripe has forgotten the request", async () => {
    const { o } = await refunding();
    stripe.lose = NO_ANSWER;
    await drain({ expectFailures: true });
    expect(stripe.refunds.size).toBe(1);
    stripe.forgetKeys();
    await again();
    expect([...stripe.refunds.values()].map((r) => r.amount)).toEqual([o.totalCents]);
    expect((await order()).status).toBe("refunded");
  });

  it("believes Stripe's message about a refund whose answer we never got", async () => {
    const { cents } = await refunding(true);
    stripe.lose = NO_ANSWER;
    await drain({ expectFailures: true });
    const [r] = stripe.refunds.values(), { paymentIntentId } = await payment();
    await say(refundEvent("refund.created", { ...r, intent: paymentIntentId! }));
    expect(await refundRow()).toMatchObject({ status: "succeeded", providerRefundId: r.id });
    await again();
    expect(await payment()).toMatchObject({ refundedCents: cents });
    expect(stripe.refunds.size).toBe(1);
  });

  it("counts a refund once when Stripe's message arrives before its answer", async () => {
    const { cents } = await refunding(true);
    const { paymentIntentId } = await payment();
    stripe.onRefund = async (r) => {
      const ev = refundEvent("refund.created", { ...r, intent: paymentIntentId! });
      await acceptStripeEvent(ev.payload, ev.signature);
      const { processStripeEvent } = await import("@/server/payments/webhooks");
      await processStripeEvent(ev.id);
    };
    await drain();
    expect(await payment()).toMatchObject({ refundedCents: cents });
    expect(await refundRow()).toMatchObject({ status: "succeeded" });
    expect((await emails()).filter((k) => k === "refund-paid")).toHaveLength(1);
  });

  it("stops at once when Stripe refuses, and tells staff", async () => {
    supportInbox();
    await refunding();
    stripe.refuse = [{ path: /refunds$/, message: "This charge has been charged back." }];
    await drain();
    expect(await refundRow()).toMatchObject({ status: "failed", error: "This charge has been charged back." });
    expect(await emails()).toContain("staff-refund");
  });

  /** A refund that arrived and then came back, because the card had been closed. */
  async function bounced(part = false) {
    supportInbox();
    const { o, cents, page } = await refunding(part);
    await drain();
    const [r] = stripe.refunds.values(), { paymentIntentId } = await payment(), staff = { id: (await db.select().from(schema.users)).find((u) => u.role === "admin")!.id, role: "admin" as const };
    const message = () => say(refundEvent("refund.failed", { ...r, intent: paymentIntentId!, status: "failed", reason: "expired_or_canceled_card" }));
    await message();
    return { o, cents, r, staff, message, page };
  }
  it("owes the customer again when their bank sends a refund back weeks later", async () => {
    const { o, message, page } = await bounced();
    await message();
    expect(await page()).toEqual([`failed ${o.totalCents}`]);
    expect(await refundRow()).toMatchObject({ status: "failed" });
    expect(await payment()).toMatchObject({ refundedCents: 0 });
    expect((await emails()).filter((k) => k === "refund-bounced" || k === "staff-refund").toSorted()).toEqual(["refund-bounced", "staff-refund"]);
    expect((await workload()).find((w) => w.kind === "refunds")!.n).toBe(1);
    expect(await mismatches()).toEqual([]);
  });

  it("still owes it when Stripe's older message, that it had arrived, turns up last", async () => {
    const { o, r, page } = await bounced();
    await say(refundEvent("refund.updated", { ...r, intent: (await payment()).paymentIntentId!, status: "succeeded" }));
    expect(await page()).toEqual([`failed ${o.totalCents}`]);
    expect(await payment()).toMatchObject({ refundedCents: 0 });
    expect(await mismatches()).toEqual([]);
  });

  it("sends a refund that came back again, and then everyone is square", async () => {
    const { o, staff, message } = await bounced();
    await admin.resendRefund(staff, (await refundRow()).id);
    await message(); // Stripe repeats itself about the first one while the second is on its way
    await drain();
    expect([...stripe.refunds.values()].map((r) => r.amount)).toEqual([o.totalCents, o.totalCents]);
    expect(await refundRow()).toMatchObject({ status: "succeeded", providerRefundId: [...stripe.refunds.keys()][1] });
    expect(await payment()).toMatchObject({ status: "refunded", refundedCents: o.totalCents });
    expect((await emails()).filter((k) => k === "refund-paid")).toHaveLength(2);
    expect(await mismatches()).toEqual([]);
    await expect(admin.resendRefund(staff, (await refundRow()).id)).rejects.toThrow(/already been dealt with/);
  });

  it("can be settled by bank transfer instead, and the customer is told how", async () => {
    const { o, staff, message, page } = await bounced();
    const { id } = await refundRow();
    await expect(admin.refundedByHand({ ...staff, role: "support" }, id, "Bank transfer on 3 March.")).rejects.toThrow(/administrator/);
    await admin.refundedByHand(staff, id, "Bank transfer on 3 March.");
    await message();
    expect(await refundRow()).toMatchObject({ status: "succeeded", decisionNote: "Bank transfer on 3 March." });
    expect(await payment()).toMatchObject({ status: "refunded", refundedCents: o.totalCents });
    expect(await page()).toEqual([`succeeded ${o.totalCents}, another way`]);
    expect(await lastEvent(o.id), "the history names who did it").toMatchObject({ actor: "staff", actorUserId: staff.id, message: expect.stringContaining("Bank transfer on 3 March.") });
    expect((await db.select().from(schema.emails)).filter((m) => m.kind === "refund-paid").at(-1)!.textBody).toContain("Bank transfer on 3 March.");
    expect(await mismatches()).toEqual([]);
  });

  it("closes the order when a refund Stripe would never send is settled another way", async () => {
    supportInbox();
    const { a, v, o } = await finished(), staff = await boss();
    stripe.refuse = [{ path: /refunds$/, message: "This charge is too old to refund." }];
    await admin.refundOrder(staff, o.id, o.totalCents, "It never arrived.");
    await drain();
    expect((await order()).status).toBe("completed");
    expect(stripe.transfers.size, "nobody is paid while the customer is owed").toBe(0);
    await admin.refundedByHand(staff, (await refundRow()).id, "Bank transfer on 3 March.");
    await drain();
    expect((await order()).status).toBe("refunded");
    expect(await lastEvent(o.id)).toMatchObject({ actor: "staff", actorUserId: staff.id, toStatus: "refunded" });
    expect((await orderView(v, o.code)).held).toBe(false);
    expect(stripe.transfers.size).toBe(0);
    expect(await earnings(a.user.id, "print")).toMatchObject({ paidCents: 0, stuckCents: 0 });
    expect(await mismatches()).toEqual([]);
  });

  it("holds the maker's pay while a part refund is owed, and tells them about it once", async () => {
    supportInbox();
    const { a, o, share } = await finished(), staff = await boss();
    stripe.refuse = [{ path: /refunds$/, message: "Try a bank transfer." }];
    await admin.refundOrder(staff, o.id, 500, "One corner is chipped.");
    await drain();
    expect(stripe.transfers.size).toBe(0);
    expect(await transfer()).toMatchObject({ status: "blocked", blockedReason: "There is an open refund or dispute on this order." });
    await expect(admin.refundOrder(staff, o.id, 500, "One corner is chipped.")).rejects.toThrow(/did not go through/);
    await admin.resendRefund(staff, (await refundRow()).id);
    await drain();
    const now = Math.round((share * (o.totalCents - 500)) / o.totalCents);
    expect([...stripe.transfers.values()].map((t) => t.amount)).toEqual([now]);
    expect((await news(a.user.id)).filter((n) => /Part of/.test(n.title))).toHaveLength(1);
  });

  it("does not refund twice when nothing was heard for hours and staff send it again", async () => {
    supportInbox();
    const { o } = await refunding(), staff = { id: (await db.select().from(schema.users)).find((u) => u.role === "admin")!.id, role: "admin" as const };
    // The first request gets through but its answer does not. After that Stripe is out of reach until the job gives up.
    stripe.lose = NO_ANSWER;
    await db.execute(sql`update jobs set max_attempts = 2 where kind = 'payment.refund'`);
    await drain({ expectFailures: true });
    stripe.down = true;
    await drain({ expectFailures: true, hurry: ["payment.refund"] });
    stripe.down = false;
    expect(await refundRow()).toMatchObject({ status: "failed" });
    expect(await emails()).toContain("staff-refund");
    expect(await deadJobs()).toEqual([]); // it is on the money page instead
    stripe.forgetKeys();
    await admin.resendRefund(staff, (await refundRow()).id);
    await drain();
    expect([...stripe.refunds.values()].map((r) => r.amount)).toEqual([o.totalCents]);
    expect((await order()).status).toBe("refunded");
  });

  it("settles a failed refund with the one staff made in Stripe's dashboard instead", async () => {
    const { cents } = await bounced(true), { paymentIntentId } = await payment();
    await say(refundEvent("refund.created", { id: "re_hand", amount: cents, intent: paymentIntentId! }));
    expect(await db.select().from(schema.refunds)).toMatchObject([{ status: "succeeded", providerRefundId: "re_hand", amountCents: cents }]);
    expect(await payment()).toMatchObject({ refundedCents: cents });
    expect(await mismatches()).toEqual([]);
  });

  it("owes nothing more once the customer's bank has taken the payment back", async () => {
    const { o, page } = await bounced(true), p = await payment();
    const waiting = async () => (await workload()).find((w) => w.kind === "refunds")!.n;
    expect(await waiting()).toBe(1);
    await say(disputeEvent(stripe, "closed", "lost", o, p.paymentIntentId!));
    expect(await waiting()).toBe(0);
    expect(await page()).toEqual([]);
  });

  it("points out a refund that Stripe has been sitting on for more than a day", async () => {
    stripe.refundStatus = "pending";
    await refunding();
    await drain();
    const waiting = async () => (await workload()).find((w) => w.kind === "refunds")!.n;
    expect(await refundRow()).toMatchObject({ status: "processing" });
    expect(await waiting()).toBe(0);
    await db.execute(sql`update refunds set updated_at = now() - interval '2 days'`);
    expect(await waiting()).toBe(1);
  });
});

describe("our own balance", () => {
  it("sets aside everything that is not ours yet", async () => {
    const { o, share } = await finished();
    stripe.balance = { available: 5_000, pending: 1_000, payouts: "manual" };
    // Finished, so only the maker's share is spoken for. The commission is ours.
    expect(await ourBalance()).toEqual({ readyCents: 5_000, clearingCents: 1_000, sweep: "manual", live: false, heldCents: share, spareCents: Math.min(5_000, 6_000 - share), shortCents: 0 });
    await drain();
    expect(await ourBalance()).toMatchObject({ readyCents: 5_000 - share, heldCents: 0, spareCents: 5_000 - share });
    // Someone else's order that has only just been paid for could still be refunded in full.
    const v = visitor(), q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const next = (await db.select().from(schema.orders)).find((x) => x.id !== o.id)!;
    expect(await ourBalance()).toMatchObject({ heldCents: 0 });
    await pay(stripe, next.checkoutId);
    await drain();
    expect(await ourBalance()).toMatchObject({ heldCents: next.totalCents });
  });

  it("warns staff once a week while Stripe empties it, or while there is too little to pay everyone", async () => {
    supportInbox();
    const { share } = await finished();
    const mail = async () => (await db.select().from(schema.emails)).filter((m) => m.kind === "staff-balance").map((m) => m.subject);
    const monday = new Date("2026-03-02T09:00:00Z"), day = 86_400_000;
    await watchBalance(monday);
    expect(await mail()).toEqual([]);
    stripe.balance = { available: 100, pending: 0, payouts: "manual" };
    await watchBalance(monday);
    await watchBalance(new Date(monday.getTime() + day));
    expect(await mail()).toEqual([`Stripe holds $${((share - 100) / 100).toFixed(2)} less than you owe`]);
    stripe.balance = { available: 1_000_000, pending: 0, payouts: "daily" };
    await watchBalance(new Date(monday.getTime() + 7 * day));
    expect((await mail()).at(-1)).toBe("Stripe is sending makers’ money to your bank");
  });
});

describe("what the law asks for", () => {
  it("lists what each person was paid in the quarter it left, with our fee in the gross and refunds out of it", async () => {
    const { a, o, share } = await finished();
    await drain();
    // One second before and one second after New Year in Sydney.
    await db.update(schema.transfers).set({ paidAt: new Date("2026-12-31T12:59:59Z") });
    await db.update(schema.makers).set({ displayName: '=HYPERLINK("http://evil.test")', abn: "51824753556" });
    const rows = await paidPerQuarter("2026-2");
    expect(rows).toMatchObject([{ does: "Printing", quarter: "2026 Q4", payments: 1, gross: o.totalCents, fee: o.totalCents - share, name: a.user.name, email: a.user.email, abn: "51824753556", suburb: "Coburg", state: "VIC" }]);
    expect(asCsv(rows).split("\r\n")[1]).toContain(`"Printing","2026 Q4","1","${(o.totalCents / 100).toFixed(2)}"`);
    // A name nobody checked must not run as a formula in the accountant's spreadsheet.
    expect(asCsv(rows)).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
    expect(await paidPerQuarter("2027-1")).toEqual([]);
    await db.update(schema.transfers).set({ paidAt: new Date("2026-12-31T13:00:01Z") });
    expect(await paidPerQuarter("2026-2")).toEqual([]);
    expect(await paidPerQuarter("2027-1")).toMatchObject([{ quarter: "2027 Q1" }]);
    // Play money is not income.
    await db.update(schema.transfers).set({ provider: "simulated" });
    expect(await paidPerQuarter("2027-1")).toEqual([]);
    expect(halves(new Date("2026-06-30T14:30:00Z")).map((h) => h.value)).toEqual(["2026-2", "2026-1", "2025-2", "2025-1"]);
  });

  it("tells staff at once when a print hurt somebody, and the customer to keep it", async () => {
    supportInbox();
    const { v, o } = await finished();
    await reportProblem(o.id, v, { problem: "It arrived broken", detail: "Snapped in half." }).catch(() => {});
    expect(await emails()).not.toContain("staff-safety");
    await db.update(schema.refunds).set({ status: "declined" });
    await reportProblem(o.id, v, { problem: "It hurt somebody, or could have", detail: "A sharp edge cut my hand." });
    const mail = await db.select().from(schema.emails);
    expect(mail.find((m) => m.kind === "staff-safety")).toMatchObject({ toEmail: "help@example.test", textBody: expect.stringContaining("two days") });
    expect(mail.filter((m) => m.kind === "refund-requested").at(-1)!.textBody).toMatch(/keep it/);
  });
});
