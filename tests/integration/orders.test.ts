import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db, schema } from "@/server/db";
import type { ShipTo } from "@/server/db/schema";
import type { Viewer } from "@/server/files/service";
import { checkoutQuotes, PriceChanged } from "@/server/orders/checkout";
import { cancelOrder, confirmReceived, decideRefund, keepWaiting, reportProblem } from "@/server/orders/customer";
import { acceptOrder, declineOrder, giveUpOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { startPayoutSetup } from "@/server/payments/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { setMakerPaused } from "@/server/people/makers";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { leaveReview } from "@/server/reviews/service";
import { binaryStl, boxTris } from "../shapes";
import { FakeStripe, signedEvent } from "./fake-stripe";
import { drain, maker, pay, place, upload, user, visitor, wipe } from "./world";

const stripe = new FakeStripe();
const part = binaryStl(boxTris(40, 30, 25));
const home: ShipTo = { name: "Sam Nguyen", line1: "1 Test Street", line2: null, suburb: "Brunswick", state: "VIC", postcode: "3056" };
const contact = { name: "Sam Nguyen", email: "sam@example.test" };

beforeAll(() => stripe.start());
afterAll(async () => {
  await stripe.stop();
  await closeDb();
});
beforeEach(async () => {
  await wipe();
  stripe.calls = [];
  stripe.refundStatus = "succeeded";
});

const order = async () => (await db.select().from(schema.orders).orderBy(schema.orders.createdAt))[0];
const emails = async () => (await db.select({ kind: schema.emails.kind, to: schema.emails.toEmail, status: schema.emails.status }).from(schema.emails)).map((e) => e.kind).sort();
const history = async (id: string) => (await db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, id)).orderBy(schema.orderEvents.createdAt)).map((e) => e.toStatus ?? "note");

async function priced(v: Viewer, patch = {}) {
  const f = await upload(v, part, "bracket.stl");
  const id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
  await drain();
  if (Object.keys(patch).length) {
    await updateQuote(v, id, patch);
    await drain();
  }
  return getQuote(v, id);
}

async function bought(v: Viewer = visitor(), patch = {}) {
  const q = await priced(v, patch);
  expect(q.status).toBe("priced");
  await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
  const o = await order();
  await pay(stripe, o.checkoutId);
  await drain();
  return { v, q, o: await order() };
}

describe("buying a print", () => {
  it("goes from file to a paid order that the nearest maker accepts, posts and gets paid for", async () => {
    const near = await maker("Coburg Prints", "coburg vic");
    await maker("Hobart Prints", "hobart tas");
    const { v, q, o } = await bought();

    // Price came from the slicer, not from us.
    const [slice] = await db.select().from(schema.slices).where(eq(schema.slices.id, q.sliceId!));
    expect(slice).toMatchObject({ status: "done", slicerVersion: "2.5.4" });
    expect(q.price).toMatchObject({ grams: slice.filamentGrams, printSeconds: slice.printSeconds, shippingCents: 990 });
    expect(q.printerId).toBe(near.printerId);

    expect(o).toMatchObject({ status: "finding_maker", totalCents: q.price!.totalCents });
    const accepted = await acceptOrder(near.user.id, o.id);
    expect(accepted).toMatchObject({ status: "accepted", makerId: near.id, dispatchBy: q.timing!.dispatchBy });
    await startPrinting(near.user.id, o.id);
    await markPosted(near.user.id, o.id, { carrier: "Australia Post", trackingNumber: "ABC123" });
    await confirmReceived(o.id, v);
    await drain();

    // Not set up for payouts yet, so the money waits and they are told.
    const transfer = async () => (await db.select().from(schema.transfers))[0];
    expect(await transfer()).toMatchObject({ status: "blocked", amountCents: q.price!.earningsCents, commissionCents: q.price!.platformFeeCents });
    expect(stripe.made(/^\/v1\/transfers$/)).toHaveLength(0);

    // They finish Stripe's form. The waiting transfer goes out once, tied to the customer's charge.
    await startPayoutSetup(near.user, "/maker/payouts");
    const [acct] = await db.select().from(schema.payoutAccounts);
    stripe.accounts.set(acct.providerAccountId, { transfers: "active", payouts: "active" });
    const ev = signedEvent("v2.core.account[configuration.recipient].capability_status_updated", { id: acct.providerAccountId, type: "v2.core.account" }, { v2: true, secret: "whsec_integration_connect" });
    expect(await acceptStripeEvent(ev.payload, ev.signature)).toBe("stored");
    await drain();
    expect(await transfer()).toMatchObject({ status: "paid", providerTransferId: expect.stringMatching(/^tr_/) });
    const [call] = stripe.made(/^\/v1\/transfers$/);
    expect(call.body).toMatchObject({ amount: String(q.price!.earningsCents), currency: "aud", destination: acct.providerAccountId, transfer_group: o.checkoutId });
    expect(call.body.source_transaction).toMatch(/^ch_/);

    expect(await history(o.id)).toEqual(["finding_maker", "note", "accepted", "printing", "dispatched", "delivered", "completed"]);
    expect(await emails()).toEqual(["maker-new-order", "order-accepted", "order-dispatched", "order-paid", "order-printing", "payout-blocked", "payout-sent", "review-invite"].sort());
    // No Resend key here, so nothing may claim to have been sent.
    expect(new Set((await db.select({ s: schema.emails.status }).from(schema.emails)).map((e) => e.s))).toEqual(new Set(["held"]));
  });

  it("sends Stripe exactly the total the customer agreed to", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { q, o } = await bought();
    const [s] = stripe.made(/checkout\/sessions$/);
    expect(Number(s.body["line_items[0][price_data][unit_amount]"])).toBe(q.price!.totalCents);
    expect(s.body).toMatchObject({ mode: "payment", client_reference_id: o.checkoutId, "line_items[0][price_data][currency]": "aud", "payment_intent_data[transfer_group]": o.checkoutId });
  });

  it("refuses to charge a total that has changed since the page was shown", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await db.update(schema.printers).set({ hourlyRateCents: 2000 }).where(eq(schema.printers.id, m.printerId));
    const e = await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents }).catch((x) => x);
    expect(e).toBeInstanceOf(PriceChanged);
    expect(e.totalCents).toBeGreaterThan(q.price!.totalCents);
    expect(await order()).toBeUndefined();
  });

  it("lets someone leave the payment page and try again without a second live order", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    const args = { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents };
    await checkoutQuotes(v, args);
    await checkoutQuotes(v, args);
    const rows = await db.select().from(schema.orders).orderBy(schema.orders.createdAt);
    expect(rows.map((r) => r.status)).toEqual(["cancelled", "awaiting_payment"]);
    expect([...stripe.sessions.values()].slice(-2).map((s) => s.status)).toEqual(["expired", "open"]);
  });

  it("does not let someone start again if they have in fact just paid", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    const args = { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents };
    await checkoutQuotes(v, args);
    [...stripe.sessions.values()].at(-1)!.status = "complete";
    await expect(checkoutQuotes(v, args)).rejects.toThrow(/just been paid/);
  });
});

describe("payment webhooks", () => {
  it("never marks an order paid without a valid signature", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const s = [...stripe.sessions.values()].at(-1)!;
    const forged = signedEvent("checkout.session.completed", { id: s.id, payment_status: "paid", payment_intent: "pi_x", amount_total: s.amount }, { secret: "whsec_wrong" });
    expect(await acceptStripeEvent(forged.payload, forged.signature)).toBe("rejected");
    expect(await acceptStripeEvent(forged.payload, null)).toBe("rejected");
    const real = signedEvent("checkout.session.completed", { id: s.id, payment_status: "unpaid", payment_intent: "pi_x", amount_total: s.amount });
    expect(await acceptStripeEvent(real.payload.replace("unpaid", "paid"), real.signature)).toBe("rejected");
    await drain();
    expect((await order()).status).toBe("awaiting_payment");
    // A genuine event that says the money has not arrived yet changes nothing either.
    expect(await acceptStripeEvent(real.payload, real.signature)).toBe("stored");
    await drain();
    expect((await order()).status).toBe("awaiting_payment");
  });

  it("treats a repeated event as one payment", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const o = await order();
    const first = await pay(stripe, o.checkoutId);
    expect(await acceptStripeEvent(first.ev.payload, first.ev.signature)).toBe("duplicate");
    await pay(stripe, o.checkoutId); // a different event about the same session
    await drain();
    expect(await db.select().from(schema.assignments)).toHaveLength(1);
    expect((await emails()).filter((k) => k === "order-paid")).toHaveLength(1);
  });

  it("does not accept a payment for the wrong amount", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const o = await order();
    await pay(stripe, o.checkoutId, { amount: 100 });
    await drain({ expectFailures: true });
    expect((await order()).status).toBe("awaiting_payment");
    expect((await db.select().from(schema.webhookEvents))[0].error).toMatch(/expected/);
  });
});

describe("when a maker is not available", () => {
  it("moves to the next nearest compatible maker when the first declines, at the same price", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    // Nearer than Geelong but cannot take it: no PLA on the shelf.
    const c = await maker("Preston Prints", "preston vic");
    await db.update(schema.printerMaterials).set({ inStock: false }).where(eq(schema.printerMaterials.printerId, c.printerId));
    const { q, o } = await bought();
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    const tried = await db.select().from(schema.assignments).orderBy(schema.assignments.attempt);
    expect(tried.map((t) => [t.makerId, t.status, t.reason])).toEqual([[a.id, "declined", "Too busy right now"], [b.id, "offered", null]]);
    const next = await acceptOrder(b.user.id, o.id);
    expect(next).toMatchObject({ makerId: b.id, printerId: b.printerId, totalCents: q.price!.totalCents });
    expect(await emails()).toContain("order-reassigned");
    // The first maker can no longer touch it.
    await expect(startPrinting(a.user.id, o.id)).rejects.toThrow(/could not find/);
    await expect(acceptOrder(a.user.id, o.id)).rejects.toThrow(/no longer waiting/);
  });

  it("re-slices for the new maker's own printer", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Prusa Person", "geelong vic", { hourly: 300, printer: { modelId: "prusa-mk4s", nickname: "MK4S", hasEnclosure: false, hasFiltration: false, materials: [{ materialId: "pla", pricePerKgCents: 4000, inStock: true, colours: [{ name: "Black", hex: "#000000" }] }] } });
    const { q, o } = await bought();
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    const [, second] = await db.select().from(schema.assignments).orderBy(schema.assignments.attempt);
    expect(second.sliceId).not.toBe(q.sliceId);
    const [s] = await db.select({ model: schema.slicerProfiles.modelId }).from(schema.slices).innerJoin(schema.slicerProfiles, eq(schema.slicerProfiles.id, schema.slices.machineProfileId)).where(eq(schema.slices.id, second.sliceId!));
    expect(s.model).toBe("prusa-mk4s");
  });

  it("moves on when the deadline passes, and an early timer does nothing", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    const { o } = await bought();
    await drain({ hurry: ["order.offer-expired"] });
    expect((await db.select().from(schema.assignments))[0].status).toBe("offered");
    await db.update(schema.assignments).set({ respondBy: new Date(Date.now() - 1000) });
    await db.execute(sql`insert into jobs (id, kind, payload) select gen_random_uuid(), 'order.offer-expired', jsonb_build_object('assignmentId', id) from assignments`);
    await drain();
    const tried = await db.select().from(schema.assignments).orderBy(schema.assignments.attempt);
    expect(tried.map((t) => [t.makerId, t.status])).toEqual([[a.id, "expired"], [b.id, "offered"]]);
    await expect(acceptOrder(a.user.id, o.id)).rejects.toThrow();
  });

  it("hands work back when a maker pauses, and keeps jobs they already accepted", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    await bought();
    expect(await setMakerPaused(a.user.id, true)).toEqual({ handedBack: 1 });
    await drain();
    const o = await order();
    await acceptOrder(b.user.id, o.id);
    expect(await setMakerPaused(b.user.id, true)).toEqual({ handedBack: 0 });
    await startPrinting(b.user.id, o.id);
    expect((await order()).status).toBe("printing");
  });

  it("finds someone else when a maker pulls out after accepting", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    const { o } = await bought();
    await acceptOrder(a.user.id, o.id);
    await giveUpOrder(a.user.id, o.id, "Printer is out of action");
    await drain();
    expect(await order()).toMatchObject({ status: "finding_maker", makerId: null });
    await acceptOrder(b.user.id, o.id);
    expect((await order()).makerId).toBe(b.id);
  });

  it("puts the order on the waiting list when nobody is left, then offers it when someone appears", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought();
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    expect((await order()).status).toBe("waitlisted");
    expect(await emails()).toContain("order-waitlisted");
    const b = await maker("Geelong Prints", "geelong vic");
    await setMakerPaused(b.user.id, false);
    await drain();
    expect((await order()).status).toBe("finding_maker");
    await acceptOrder(b.user.id, o.id);
    // The customer never lost the ability to see their order.
    expect((await getQuote(v, o.quoteId!)).status).toBe("ordered");
  });

  it("asks the customer rather than charging more when everyone else is dearer", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Pricey Prints", "geelong vic", { hourly: 5000, rate: 4000 });
    const { v, o } = await bought();
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    expect((await order()).status).toBe("needs_customer");
    await keepWaiting(o.id, v);
    expect((await order()).status).toBe("waitlisted");
    await cancelOrder(o.id, v);
    await drain();
    expect((await order()).status).toBe("refunded");
  });

  it("pays a replacement maker at least their own price, out of our commission", async () => {
    // Commission is charged on the print and never on postage. So a second maker with cheap printing
    // and dear postage can fit the price paid and still be owed more than the first would have been.
    const a = await maker("Coburg Prints", "coburg vic", { hourly: 3000 });
    const b = await maker("Geelong Prints", "geelong vic", { hourly: 100 });
    const { q, o } = await bought();
    const hours = q.price!.printSeconds / 3600;
    const cheaper = Math.floor(hours * 3000) - Math.ceil(hours * 100) - 40;
    expect(cheaper).toBeGreaterThan(200);
    await db.update(schema.makerShippingRates).set({ priceCents: q.price!.shippingCents + cheaper }).where(eq(schema.makerShippingRates.makerId, b.id));
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    const next = await acceptOrder(b.user.id, o.id);
    expect(next.totalCents).toBe(q.price!.totalCents);
    expect(next.price.earningsCents + next.platformFeeCents).toBe(next.totalCents);
    expect(next.price.earningsCents).toBeGreaterThan(q.price!.earningsCents);
    expect(next.platformFeeCents).toBeLessThan(q.price!.platformFeeCents);
    expect(next.platformFeeCents).toBeGreaterThanOrEqual(0);
  });
});

describe("cancelling and refunds", () => {
  it("refunds everything when the customer cancels before printing", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought();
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
    const { v, o } = await bought();
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await expect(cancelOrder(o.id, v)).rejects.toThrow(/Printing has started/);
  });

  it("holds the maker's money while a problem is open, then pays their share after a part refund", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const staff = await user("Ada Admin", "admin");
    const { v, o } = await bought();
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
    const { v, o } = await bought();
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
    const { v, o } = await bought();
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Sendle", trackingNumber: "S1" });
    const [p] = (await db.select().from(schema.payments)).filter((x) => x.status === "succeeded");
    const dispute = (status: string, type: string) => signedEvent(type, { id: "dp_1", object: "dispute", status, reason: "fraudulent", amount: o.totalCents, payment_intent: p.paymentIntentId });
    const opened = dispute("needs_response", "charge.dispute.created");
    await acceptStripeEvent(opened.payload, opened.signature);
    await drain();
    await expect(confirmReceived(o.id, v)).rejects.toThrow(/open problem/);
    const won = dispute("won", "charge.dispute.closed");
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
    const { o } = await bought();
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await markPosted(a.user.id, o.id, { carrier: "Australia Post", trackingNumber: "X1" });
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.kind, "order.auto-complete"));
    expect(job.runAt.getTime()).toBeGreaterThan(Date.parse(`${o.arriveTo}T00:00:00Z`));
    await drain({ hurry: ["order.auto-complete"] });
    expect((await order()).status).toBe("completed");
  });
});

describe("reviews", () => {
  it("allows one review, only after the order is finished, and only by the buyer", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought();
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
    const { o } = await bought();
    const forged = db.insert(schema.reviews).values({ orderId: o.id, makerId: a.id, rating: 5, authorName: "Nobody" });
    await expect(forged.then(() => "stored", (e) => String(e.cause ?? e))).resolves.toMatch(/not finished/);
  });

  it("keeps history append-only", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought();
    await expect(db.update(schema.orderEvents).set({ message: "rewritten" }).then(() => "changed", (e) => String(e.cause ?? e))).resolves.toMatch(/append-only/);
  });
});
