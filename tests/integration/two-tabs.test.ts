import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { checkoutQuotes } from "@/server/orders/checkout";
import { recordPaid } from "@/server/payments/service";
import { createRequest, declineInvite, submitProposal } from "@/server/requests/service";
import { setUnits, updateQuote, type Quote } from "@/server/quotes/service";
import type { Viewer } from "@/server/files/service";
import { contact, home, openShop, order, priced } from "./shop";
import { designer, drain, maker, pay, visitor } from "./world";

const stripe = openShop();
const toPay = (v: Viewer, q: Quote) => checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
/** Somebody on the payment page, with the price page still open in another tab. */
async function paying() {
  await maker("Dana", "brunswick vic");
  const v = visitor(), q = await priced(v);
  await toPay(v, q);
  return { v, q, o: await order() };
}
const orders = async () => (await db.select().from(schema.orders).orderBy(schema.orders.createdAt)).map((o) => o.status);

it("closes the payment page when they change the print, so nobody gets 50 for the price of one", async () => {
  for (const change of [(v: Viewer, id: string) => updateQuote(v, id, { quantity: 50 }), (v: Viewer, id: string) => setUnits(v, id, "in")]) {
    const { v, q, o } = await paying();
    await change(v, q.id);
    expect([[...stripe.sessions.values()].at(-1)!.status, (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status]).toEqual(["expired", "cancelled"]);
  }
});

it("keeps the print as it was once they have paid, even before Stripe has told us", async () => {
  const { v, q, o } = await paying(), { sessions } = stripe;
  [...sessions.values()].at(-1)!.status = "complete";
  await expect(updateQuote(v, q.id, { quantity: 50 })).rejects.toThrow("just been paid");
  await pay(stripe, o.checkoutId);
  await drain();
  await expect(updateQuote(v, q.id, { quantity: 50 })).rejects.toThrow("already been ordered");
  expect((await db.select().from(schema.quotes))[0]).toMatchObject({ quantity: 1, status: "ordered" });
});

it("opens one payment page however often they press the button, and says so in words", async () => {
  await maker("Dana", "brunswick vic");
  const v = visitor(), q = await priced(v), all = await Promise.allSettled([toPay(v, q), toPay(v, q), toPay(v, q)]);
  expect(all.filter((r) => r.status === "fulfilled").length).toBeLessThanOrEqual(1);
  for (const r of all) if (r.status === "rejected") expect(r.reason.message).toMatch(/You have not been charged|just been paid/);
  // And the next press works.
  await toPay(v, q);
  expect((await orders()).filter((s) => s === "awaiting_payment")).toHaveLength(1);
});

it("lets nobody else close it", async () => {
  const { q } = await paying();
  await expect(toPay(visitor(), q)).rejects.toThrow("could not find");
  expect(await orders()).toEqual(["awaiting_payment"]);
});

it("sends back money for a page that had closed, while the order that replaced it carries on", async () => {
  const { v, q, o } = await paying();
  const [old] = await db.select().from(schema.payments).where(eq(schema.payments.checkoutId, o.checkoutId));
  await toPay(v, q);
  expect(await recordPaid({ sessionId: old.sessionId!, paymentIntentId: "pi_late", chargeId: "ch_late", amountCents: old.amountCents, livemode: false })).toBe("late");
  await drain();
  expect([(await db.select().from(schema.refunds)).map((r) => [r.status, r.amountCents]), await orders()]).toEqual([[["succeeded", o.totalCents]], ["cancelled", "awaiting_payment"]]);
});

it("takes one answer to a brief after the other, when a designer presses twice or changes their mind", async () => {
  const d = await designer("Priya Designs"), quote = { priceCents: 12_000, deliveryDays: 4, scope: "Measure from photos and model the gear.", revisions: 1 };
  const live = async (id: string) => (await db.select().from(schema.proposals).where(eq(schema.proposals.requestId, id))).filter((p) => p.status === "submitted").length;
  for (let i = 0; i < 5; i++) {
    const r = await createRequest(visitor(), {
      kind: "repair", specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam",
      whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [d.id],
    });
    const { id } = (await db.select().from(schema.designRequests).where(eq(schema.designRequests.code, r.code)))[0];
    const send = () => submitProposal(d.user.id, r.code, quote), pass = (undo = false) => declineInvite(d.user.id, r.code, undo);
    for (const both of [[send(), send(), send()], [send(), pass(), send(), pass(true)]]) expect((await Promise.allSettled(both)).flatMap((x) => (x.status === "rejected" ? [x.reason.cause?.message ?? x.reason.message] : []))).toEqual([]);
    expect(await live(id)).toBeLessThanOrEqual(1);
    await send();
    expect(await live(id)).toBe(1);
  }
});

it("keeps the last change when the same price is changed in many tabs at once, and says so to the others in words", async () => {
  await maker("Dana", "brunswick vic");
  const v = visitor(), q = await priced(v), all = await Promise.allSettled(Array.from({ length: 24 }, (_, i) => updateQuote(v, q.id, { quantity: i + 2 })));
  for (const r of all) if (r.status === "rejected") expect(r.reason.message).toMatch(/changing in another tab/);
  const now = await updateQuote(v, q.id, { quantity: 3 });
  expect([now.status, now.quantity]).toEqual(["priced", 3]);
});
