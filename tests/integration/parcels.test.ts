import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { closeReport, refundOrder } from "@/server/admin/service";
import { db, schema } from "@/server/db";
import type { Viewer } from "@/server/files/service";
import { anySize, findPrinters } from "@/server/matching/query";
import { findForgotten, shareOut } from "@/server/orders/assign";
import { checkoutQuotes } from "@/server/orders/checkout";
import { cancelOrder, confirmReceived, keepWaiting, reportProblem } from "@/server/orders/customer";
import { acceptOrder, declineOrder, giveUpOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { makerJob, makerJobs, makerWaiting } from "@/server/orders/maker-view";
import { add, titles } from "@/server/orders/parcel";
import { orderView } from "@/server/orders/view";
import { startPayoutSetup } from "@/server/payments/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { answerManualQuote, chooseManualQuote, requestManualQuote } from "@/server/quotes/manual";
import { intoParcels } from "@/server/quotes/parcels";
import { saveShippingRates } from "@/server/people/makers";
import { createQuote, evaluate, getQuote, updateQuote, type QuotePatch } from "@/server/quotes/service";
import { binaryStl, boxTris } from "../shapes";
import { refundEvent } from "./fake-stripe";
import { contact, emails, history, home, monthLater, openShop, part } from "./shop";
import { drain, maker, pay, place, POST, upload, user, visitor } from "./world";

const stripe = openShop();
const lid = binaryStl(boxTris(52.2, 33.1, 8.4));
const POSTED = { carrier: "Australia Post", trackingNumber: "ABC123" };
const PETG = { materialId: "petg", pricePerKgCents: 5000, inStock: true, colours: [{ name: "Black", hex: "#1c1c1c" }] };
const PLA = { ...PETG, materialId: "pla" };

const orders = () => db.select().from(schema.orders).orderBy(schema.orders.id);
const offers = async () => (await db.select({ title: schema.orders.title, maker: schema.makers.displayName, status: schema.assignments.status, earns: schema.assignments.earningsCents }).from(schema.assignments).innerJoin(schema.orders, eq(schema.orders.id, schema.assignments.orderId)).innerJoin(schema.makers, eq(schema.makers.id, schema.assignments.makerId)).orderBy(schema.assignments.attempt, schema.orders.id));
const row = async (id: string) => (await db.select().from(schema.makers).where(eq(schema.makers.id, id)))[0];
const refunds = () => stripe.made(/^\/v1\/refunds$/).map((c) => Number(c.body.amount));

/** A bracket and a lid, priced one after the other. */
async function bag(v: Viewer, patches: QuotePatch[] = []) {
  const ids: string[] = [];
  for (const [n, [stl, name]] of ([[part, "bracket.stl"], [lid, "lid.stl"]] as const).entries()) {
    const id = await createQuote(v, { fileId: (await upload(v, stl, name)).id }, await place("brunswick vic"));
    if (patches[n]) await updateQuote(v, id, patches[n]);
    ids.push(id);
  }
  await drain();
  return Promise.all(ids.map((id) => getQuote(v, id)));
}

/** Pays for the bracket and the lid together. */
async function bought(patches?: QuotePatch[]) {
  const v = visitor(), quotes = await bag(v, patches);
  const total = add(await intoParcels(quotes), (p) => add(p.prints, (x) => x.price.totalCents));
  await checkoutQuotes(v, { quoteIds: quotes.map((q) => q.id), contact, shipTo: home, agreedTotalCents: total });
  await pay(stripe, (await orders())[0].checkoutId);
  await drain();
  const [bracket, cap] = await orders();
  return { v, quotes, bracket, lid: cap, total };
}

describe("two prints from one maker", () => {
  it("pays postage once and is one question for the maker", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { quotes: [q1, q2], bracket, lid, total } = await bought();
    expect(total).toBe(q1.price!.itemsCents + q2.price!.itemsCents + POST.priceCents);
    expect(bracket).toMatchObject({ title: "bracket", status: "finding_maker", totalCents: q1.price!.totalCents });
    expect(lid).toMatchObject({ title: "lid", status: "finding_maker", totalCents: q2.price!.itemsCents, price: { shippingCents: 0, shippingLabel: "Same parcel as bracket" } });
    expect(bracket.parcelId).not.toBeNull();
    expect([lid.parcelId, lid.dispatchBy, lid.arriveTo]).toEqual([bracket.parcelId, bracket.dispatchBy, bracket.arriveTo]);
    expect([...stripe.sessions.values()].at(-1)!.amount).toBe(total);

    expect((await emails()).filter((e) => e === "maker-new-order")).toHaveLength(1);
    const m = await row(a.id), { offers: asked } = await makerJobs(m);
    expect(asked.map((jobs) => jobs.map((j) => j.title))).toEqual([["bracket", "lid"]]);
    expect(add(asked[0], (j) => j.earningsCents)).toBe(total - bracket.platformFeeCents - lid.platformFeeCents);
    expect((await makerWaiting(m)).offers).toBe(1);
    const v = await makerJob(a.user.id, lid.code);
    expect(v).toMatchObject({ prints: 2, altogetherCents: total - bracket.platformFeeCents - lid.platformFeeCents, parcel: [{ title: "bracket" }] });
  });

  it("is accepted, printed and posted as one job, then checked and paid print by print", async () => {
    const a = await maker("Coburg Prints", "coburg vic", { profile: { maxOpenJobs: 2 } });
    await startPayoutSetup(a.user, "/maker/payouts");
    const { v, bracket, lid } = await bought();
    await acceptOrder(a.user.id, lid.id);
    expect((await orders()).map((o) => [o.status, o.makerId])).toEqual([["accepted", a.id], ["accepted", a.id]]);
    // Two prints in one parcel are one job, so this maker still has room for another.
    expect(await findPrinters({ need: anySize("pla"), printerId: a.printerId, limit: 1 })).toHaveLength(1);
    await startPrinting(a.user.id, bracket.id);
    await markPosted(a.user.id, bracket.id, POSTED);
    expect((await orders()).map((o) => [o.status, o.trackingNumber])).toEqual([["dispatched", "ABC123"], ["dispatched", "ABC123"]]);
    const sent = await emails();
    for (const kind of ["order-accepted", "order-printing", "order-dispatched"]) expect(sent.filter((e) => e === kind)).toHaveLength(1);
    await confirmReceived(lid.id, v);
    expect((await orders()).map((o) => o.status)).toEqual(["dispatched", "completed"]);
    const [t] = await db.select().from(schema.transfers);
    expect(t).toMatchObject({ orderId: lid.id, amountCents: lid.price.earningsCents });
    // The other one still finishes by itself if nobody says anything.
    await monthLater(bracket.id);
    await drain({ hurry: ["order.auto-complete"] });
    expect((await orders()).map((o) => o.status)).toEqual(["completed", "completed"]);
  });

  it("goes to the next maker together, who earns at least their own price", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic", { hourly: 300 });
    const { bracket, lid } = await bought();
    await declineOrder(a.user.id, lid.id, "Too busy right now");
    await drain();
    expect((await offers()).map((x) => [x.title, x.maker, x.status])).toEqual([["bracket", "Coburg Prints", "declined"], ["lid", "Coburg Prints", "declined"], ["bracket", "Geelong Prints", "offered"], ["lid", "Geelong Prints", "offered"]]);
    // Geelong charges less, so everything the customer paid beyond our commission goes to them.
    const kept = [bracket, lid].map((o) => o.totalCents - o.platformFeeCents);
    expect((await offers()).slice(2).map((x) => x.earns)).toEqual(kept);
    await acceptOrder(b.user.id, bracket.id);
    await startPrinting(b.user.id, bracket.id);
    await giveUpOrder(b.user.id, lid.id, "Printer is out of action");
    await drain();
    // Nobody is left, so both wait and the customer hears about it once.
    expect((await orders()).map((o) => [o.status, o.makerId])).toEqual([["waitlisted", null], ["waitlisted", null]]);
    expect((await emails()).filter((e) => e === "order-waitlisted")).toHaveLength(1);
  });

  it("closes the whole offer when the time to answer runs out", async () => {
    await maker("Coburg Prints", "coburg vic");
    await maker("Geelong Prints", "geelong vic");
    await bought();
    await db.update(schema.assignments).set({ respondBy: new Date(Date.now() - 1000) });
    await db.execute(sql`insert into jobs (id, kind, payload) select gen_random_uuid(), 'order.offer-expired', jsonb_build_object('assignmentId', id) from assignments`);
    await drain();
    expect((await offers()).map((x) => [x.maker, x.status])).toEqual([["Coburg Prints", "expired"], ["Coburg Prints", "expired"], ["Geelong Prints", "offered"], ["Geelong Prints", "offered"]]);
    expect((await emails()).filter((e) => e === "order-reassigned")).toHaveLength(1);
  });
});

describe("one print leaves the parcel", () => {
  it("leaves the postage with the print that is still coming", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, bracket, lid, total } = await bought();
    await acceptOrder(a.user.id, bracket.id);
    expect((await orderView(v, bracket.code)).cancelCents).toBe(bracket.totalCents - POST.priceCents);
    await cancelOrder(bracket.id, v);
    await drain();
    expect(refunds()).toEqual([bracket.totalCents - POST.priceCents]);
    const [gone, left] = await orders();
    expect(gone).toMatchObject({ status: "refunded", parcelId: null, price: { shippingCents: 0 } });
    expect(left).toMatchObject({ status: "accepted", totalCents: lid.totalCents + POST.priceCents, price: { shippingCents: POST.priceCents, earningsCents: lid.price.earningsCents + POST.priceCents } });
    expect((await offers()).map((x) => [x.status, x.earns])).toEqual([["withdrawn", bracket.price.earningsCents - POST.priceCents], ["accepted", lid.price.earningsCents + POST.priceCents]]);
    // Cancelling the last one gives the rest back, postage and all.
    await cancelOrder(lid.id, v);
    await drain();
    expect(add(refunds(), (n) => n)).toBe(total);
  });

  it("gives all of its own cost back when it never carried the postage", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { v, bracket, lid } = await bought();
    await cancelOrder(lid.id, v);
    await drain();
    expect(refunds()).toEqual([lid.totalCents]);
    const [left] = await orders();
    expect(left).toMatchObject({ status: "finding_maker", totalCents: bracket.totalCents });
    // The maker who was asked about both is still being asked about the one that is left.
    expect((await offers()).map((x) => [x.title, x.status])).toEqual([["bracket", "offered"], ["lid", "withdrawn"]]);
  });

  it("asks again at once when the rest was waiting for someone who could make both", async () => {
    const a = await maker("Coburg Prints", "coburg vic", { printer: { materials: [PLA, PETG] } });
    const b = await maker("Geelong Prints", "geelong vic", { printer: { materials: [PLA] } });
    const { v, bracket, lid } = await bought([{}, { materialId: "petg" }]);
    await declineOrder(a.user.id, bracket.id, "Too busy right now");
    await drain();
    // Geelong has no PETG, so nobody left can take both.
    expect((await orders()).map((o) => o.status)).toEqual(["waitlisted", "waitlisted"]);
    await cancelOrder(lid.id, v);
    await drain();
    expect((await offers()).filter((x) => x.status === "offered")).toMatchObject([{ title: "bracket", maker: "Geelong Prints" }]);
    await acceptOrder(b.user.id, bracket.id);
    // The one who said no is still not asked again.
    expect(await history(bracket.id)).toEqual(["finding_maker", "note", "note", "waitlisted", "finding_maker", "note", "accepted"]);
  });

  it("asks the customer once when others would cost more, and both wait together", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Pricey Prints", "geelong vic", { hourly: 5000, rate: 4000 });
    const { v, bracket, lid } = await bought();
    await declineOrder(a.user.id, bracket.id, "Too busy right now");
    await drain();
    expect((await orders()).map((o) => o.status)).toEqual(["needs_customer", "needs_customer"]);
    expect((await emails()).filter((e) => e === "order-needs-decision")).toHaveLength(1);
    await keepWaiting(lid.id, v);
    expect((await orders()).map((o) => o.status)).toEqual(["waitlisted", "waitlisted"]);
  });

  it("holds everything while one file is checked, then lets the rest go ahead without it", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Geelong Prints", "geelong vic");
    const boss = { id: (await user("Ada Admin", "admin")).id, role: "admin" as const };
    const { bracket, lid } = await bought();
    await declineOrder(a.user.id, bracket.id, "This should not be printed");
    await drain();
    expect((await offers()).filter((x) => x.status === "offered")).toEqual([]);
    expect(await findForgotten(new Date(Date.now() + 600_000))).toBe(0);
    await refundOrder(boss, bracket.id, bracket.totalCents - POST.priceCents, "We do not print this");
    await drain();
    expect(refunds()).toEqual([bracket.totalCents - POST.priceCents]);
    expect((await offers()).filter((x) => x.status === "offered")).toMatchObject([{ title: "lid", maker: "Geelong Prints" }]);
    expect((await orders())[1].totalCents).toBe(lid.totalCents + POST.priceCents);
  });

  it("goes ahead with both when the file turns out to be fine", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Geelong Prints", "geelong vic");
    const boss = { id: (await user("Ada Admin", "admin")).id, role: "admin" as const };
    const { lid } = await bought();
    await declineOrder(a.user.id, lid.id, "This should not be printed");
    await drain();
    const [report] = await db.select().from(schema.reports);
    expect(report.orderId).toBe(lid.id);
    await closeReport(boss, report.id, false);
    await drain();
    expect((await offers()).filter((x) => x.status === "offered").map((x) => [x.title, x.maker])).toEqual([["bracket", "Geelong Prints"], ["lid", "Geelong Prints"]]);
  });

  it("understands a refund made by hand in Stripe for just one of them", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { bracket, lid } = await bought();
    const [{ paymentIntentId }] = await db.select().from(schema.payments);
    const ev = refundEvent("refund.created", { id: "re_hand", amount: bracket.totalCents - POST.priceCents, intent: paymentIntentId! });
    await acceptStripeEvent(ev.payload, ev.signature);
    await drain();
    expect((await orders()).map((o) => [o.status, o.totalCents])).toEqual([["refunded", bracket.totalCents - POST.priceCents], ["finding_maker", lid.totalCents + POST.priceCents]]);
  });
});

describe("a parcel after it is posted", () => {
  it("treats a lost parcel as a problem with everything in it", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, bracket, lid } = await bought();
    await acceptOrder(a.user.id, bracket.id);
    await startPrinting(a.user.id, bracket.id);
    await markPosted(a.user.id, bracket.id, POSTED);
    await reportProblem(lid.id, v, { problem: "It has not arrived", detail: "" });
    const asked = await db.select().from(schema.refunds).orderBy(schema.refunds.orderId);
    expect(asked.map((r) => [r.orderId, r.status, r.amountCents])).toEqual([[bracket.id, "requested", bracket.totalCents], [lid.id, "requested", lid.totalCents]]);
    expect((await emails()).filter((e) => e === "refund-requested")).toHaveLength(1);
    await expect(confirmReceived(bracket.id, v)).rejects.toThrow(/open problem/);
  });

  it("keeps other problems to the print they are about", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, bracket, lid } = await bought();
    await acceptOrder(a.user.id, bracket.id);
    await startPrinting(a.user.id, bracket.id);
    await markPosted(a.user.id, bracket.id, POSTED);
    await reportProblem(bracket.id, v, { problem: "It arrived broken", detail: "Snapped in half." });
    expect(await db.select().from(schema.refunds)).toHaveLength(1);
    await confirmReceived(lid.id, v);
    expect((await orders()).map((o) => o.status)).toEqual(["dispatched", "completed"]);
  });
});

describe("prints that do not share a parcel", () => {
  const split = async (v: Viewer, patches?: QuotePatch[]) => (await intoParcels(await bag(v, patches))).map((p) => p.prints.map((x) => [x.quote.title, x.price.shippingCents]));

  it("posts apart when the maker's rate cannot take both", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const quotes = await bag(visitor());
    const heaviest = Math.max(...quotes.map((q) => q.price!.grams)) + 120;
    await db.update(schema.makerShippingRates).set({ maxGrams: Math.ceil(heaviest) + 1 }).where(eq(schema.makerShippingRates.makerId, a.id));
    expect((await intoParcels(quotes)).map((p) => p.prints.map((x) => x.price.shippingCents))).toEqual([[990], [990]]);
  });

  it("never charges more than posting them apart", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const quotes = await bag(visitor());
    const heaviest = Math.ceil(Math.max(...quotes.map((q) => q.price!.grams)) + 120);
    await db.update(schema.makerShippingRates).set({ maxGrams: heaviest + 1 }).where(eq(schema.makerShippingRates.makerId, a.id));
    const big = (priceCents: number) => db.insert(schema.makerShippingRates).values({ ...POST, makerId: a.id, label: "Big box", priceCents }).returning();
    const [dear] = await big(1981);
    expect((await intoParcels(quotes)).map((p) => p.prints.length)).toEqual([1, 1]);
    await db.update(schema.makerShippingRates).set({ priceCents: 1980 }).where(eq(schema.makerShippingRates.id, dear.id));
    expect((await intoParcels(quotes)).map((p) => p.prints.map((x) => x.price.shippingCents))).toEqual([[1980, 0]]);
  });

  it("does not slow down a print that was going to be faster", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const [express] = await db.insert(schema.makerShippingRates).values({ ...POST, makerId: a.id, label: "Express", priceCents: 1500, transitDaysMin: 1, transitDaysMax: 2 }).returning();
    const [parcel] = await intoParcels(await bag(visitor(), [{}, { shippingRateId: `maker:${express.id}` }]));
    expect(parcel.prints.map((x) => [x.price.shippingCents, x.price.shippingLabel])).toEqual([[1500, "Express"], [0, "Same parcel as bracket"]]);
  });

  it("keeps the service somebody chose when the maker saves their prices again", async () => {
    const a = await maker("Coburg Prints", "coburg vic"), express = { ...POST, label: "Express", priceCents: 1500, transitDaysMin: 1, transitDaysMax: 2 }, letter = { ...POST, label: "Letter", priceCents: 300, maxGrams: 1 };
    await saveShippingRates(a.user.id, [POST, express, letter]);
    const rates = async () => (await db.select().from(schema.makerShippingRates).orderBy(schema.makerShippingRates.priceCents)).map((r) => [r.label, r.priceCents]);
    const [chosen] = await db.select().from(schema.makerShippingRates).where(eq(schema.makerShippingRates.label, "Express"));
    const quotes = await bag(visitor(), [{ shippingRateId: `maker:${chosen.id}` }]);
    await saveShippingRates(a.user.id, [{ ...express, priceCents: 1700 }, POST]);
    expect(await rates()).toEqual([["Tracked post", 990], ["Express", 1700]]);
    expect((await evaluate(quotes[0])).price).toMatchObject({ shippingLabel: "Express", shippingCents: 1700 });
    // Two of the same name are two prices, however often they are saved.
    for (let i = 0; i < 2; i++) await saveShippingRates(a.user.id, [POST, POST]);
    expect(await rates()).toEqual([["Tracked post", 990], ["Tracked post", 990]]);
  });

  it("leaves collections, different makers and different places alone", async () => {
    await maker("Coburg Prints", "coburg vic", { profile: { offersCollection: true }, printer: { materials: [PLA] } });
    await maker("Geelong Prints", "geelong vic", { printer: { materials: [PETG] } });
    expect(await split(visitor(), [{ delivery: "collect" }, { delivery: "collect" }])).toEqual([[["bracket", 0]], [["lid", 0]]]);
    expect(await split(visitor(), [{}, { materialId: "petg" }])).toEqual([[["bracket", 990]], [["lid", 990]]]);
    expect(await split(visitor(), [{}, { destination: await place("geelong vic") }])).toEqual([[["bracket", 990]], [["lid", 990]]]);
  });

  it("does not touch postage a maker worked out by hand", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const v = visitor(), [, second] = await bag(v);
    const open = await createQuote(v, { fileId: (await upload(v, binaryStl(boxTris(30, 30, 30).slice(2)), "open.stl")).id }, await place("brunswick vic"));
    await drain();
    await requestManualQuote(v, open, { email: contact.email, note: "" });
    const [asked] = await db.select().from(schema.manualQuotes);
    await answerManualQuote(a.user.id, asked.id, { itemsCents: 3000, shippingCents: 1200, productionDays: 3, note: "" });
    await chooseManualQuote(v, open, asked.id);
    const byHand = await getQuote(v, open);
    expect((await intoParcels([byHand, second])).map((p) => p.prints.map((x) => x.price.shippingCents))).toEqual([[1200], [990]]);
  });
});

it("starts the search again for a paid parcel that went quiet, once", async () => {
  const a = await maker("Coburg Prints", "coburg vic");
  await bought();
  const later = new Date(Date.now() + 600_000);
  expect(await findForgotten(later)).toBe(0);
  await db.delete(schema.assignments).where(eq(schema.assignments.makerId, a.id));
  expect(await findForgotten()).toBe(0); // too soon to worry
  expect(await findForgotten(later)).toBe(1);
  expect(await findForgotten(later)).toBe(0); // the search is booked
  await drain();
  expect((await offers()).map((x) => x.status)).toEqual(["offered", "offered"]);
});

describe("the sums behind a parcel", () => {
  it("tops a new maker up out of our commission, never past it and never from the customer", () => {
    const job = [{ totalCents: 3000, platformFeeCents: 200 }, { totalCents: 1000, platformFeeCents: 100 }];
    expect(shareOut(job, 3500)).toEqual([2800, 900]); // asked for less, so they simply get what is there
    expect(shareOut(job, 3850)).toEqual([2950, 900]);
    expect(shareOut(job, 3950)).toEqual([3000, 950]);
    expect(shareOut(job, 9999)).toEqual([3000, 1000]);
  });

  it("names a parcel in a sentence", () => {
    const t = (...names: string[]) => titles(names.map((title) => ({ title })));
    expect([t("lid"), t("lid", "bracket"), t("lid", "bracket", "hook"), t("a", "b", "c", "d")]).toEqual(["lid", "lid and bracket", "lid and 2 more", "a and 3 more"]);
  });
});
