import { eq, inArray, sql } from "drizzle-orm";
import pg from "pg";
import { describe, expect, it, vi } from "vitest";
import { providersToCheck } from "@/server/admin/desk";
import { bagView, setInBag, type BagPrint } from "@/server/bag";
import { db, schema } from "@/server/db";
import type { Viewer } from "@/server/files/service";
import { checkoutQuotes } from "@/server/orders/checkout";
import { add } from "@/server/orders/parcel";
import { saveShippingRates } from "@/server/people/makers";
import { answerManualQuote, chooseManualQuote, requestManualQuote } from "@/server/quotes/manual";
import { createQuote, updateQuote, type QuotePatch } from "@/server/quotes/service";
import { quoteView, type QuoteView } from "@/server/quotes/view";
import { isSaved, savedAmong } from "@/server/saved";
import { binaryStl, boxTris } from "../shapes";
import { contact, home, openShop, part } from "./shop";
import { drain, maker, pay, place, POST, upload, user, visitor } from "./world";

const stripe = openShop();
const { quotes: Q, manualQuotes: MQ, makers: M, slices: S } = schema;
const lid = binaryStl(boxTris(52.2, 33.1, 8.4)), leaky = binaryStl(boxTris(30, 30, 30).slice(2));

/** How many questions the database is asked while this runs. */
async function asked(run: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(pg.Client.prototype, "query");
  try {
    await run();
    return spy.mock.calls.filter(([q]) => !(typeof q === "string" && q.startsWith("set "))).length;
  } finally {
    spy.mockRestore();
  }
}

/** One print of every sort a bag can hold, by name. */
async function everySort() {
  const near = await maker("Coburg Prints", "coburg vic", { profile: { offersCollection: true } }), far = await maker("Geelong Prints", "geelong vic");
  const out = await maker("Preston Prints", "preston vic", { printer: { modelId: "prusa-mk4s", hasEnclosure: false, hasFiltration: false } }), unposted = await maker("Ballarat Prints", "ballarat vic");
  const v: Viewer = { ...visitor(), userId: (await user("Sam Nguyen")).id }, ids: Record<string, string> = {}, brunswick = await place("brunswick vic");
  const start = async (name: string, stl: Buffer, patch?: QuotePatch) => {
    ids[name] = await createQuote(v, { fileId: (await upload(v, stl, `${name}.stl`)).id }, brunswick);
    if (patch) await updateQuote(v, ids[name], patch);
  };
  const byHand = async (name: string, m?: typeof near) => {
    await start(name, leaky);
    await drain();
    await requestManualQuote(v, ids[name], { note: "" });
    const [row] = m ? await db.select().from(MQ).where(sql`${MQ.quoteId} = ${ids[name]} and ${MQ.printerId} = ${m.printerId}`) : [];
    if (!row) return;
    await answerManualQuote(m!.user.id, row.id, { itemsCents: 3000, shippingCents: 1200, productionDays: 3, note: "" });
    await chooseManualQuote(v, ids[name], row.id);
  };
  await start("bracket", part);
  await start("lid", lid);
  await start("collected", part, { delivery: "collect", quantity: 3 });
  await start("further", part, { printerId: far.printerId, colour: "White" });
  await start("maker paused", part, { printerId: out.printerId });
  await start("no postage", part, { printerId: unposted.printerId });
  await start("expired", lid);
  await start("taken down", part);
  await start("leaky", leaky);
  await byHand("by hand", near);
  await byHand("by hand, paused", out);
  await byHand("asking");
  await start("slicing", part);
  await drain();
  const [d] = await db.insert(schema.designs).values({ slug: "clip", title: "Clip", summary: "", sourceId: "originals", sourceRef: "clip", creatorName: "Ana", licenceId: "cc-by", categoryId: "desk", status: "hidden" }).returning();
  await db.update(Q).set({ designId: d.id }).where(eq(Q.id, ids["taken down"]));
  await db.update(Q).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(Q.id, ids.expired));
  await db.update(M).set({ pausedAt: new Date() }).where(eq(M.id, out.id));
  await saveShippingRates(unposted.user.id, []);
  // The slicer has not got to these two.
  await updateQuote(v, ids.slicing, { quality: "fine" });
  await start("being read", part);
  const names = Object.keys(ids);
  await db.update(Q).set({ baggedAt: sql`now() - make_interval(mins => array_position(array[${sql.join(names.map((n) => sql`${ids[n]}`), sql`, `)}], ${Q.id}::text))` }).where(inArray(Q.id, Object.values(ids)));
  return { v, ids, nameOf: new Map(names.map((n) => [ids[n], n])) };
}
const all = (b: Awaited<ReturnType<typeof bagView>>) => [...b.parcels.flatMap((p) => p.prints), ...b.stuck];

describe("the bag", () => {
  it("says of every print what its own page says, and asks no more for twelve than for two", async () => {
    const { v, ids, nameOf } = await everySort();
    const bag = await bagView(v), name = (i: { id: string }) => nameOf.get(i.id)!;
    expect(bag.parcels.map((p) => p.prints.map((i) => [name(i), i.printer?.makerName, i.price!.shippingCents]))).toEqual([
      [["bracket", "Coburg Prints", 990], ["lid", "Coburg Prints", 0]], [["collected", "Coburg Prints", 0]], [["further", "Geelong Prints", 990]], [["maker paused", undefined, 990]], [["no postage", undefined, 990]], [["by hand", "Coburg Prints", 1200]],
    ]);
    expect(bag.payFor.map((id) => name({ id }))).toEqual(["bracket", "lid", "collected", "further", "maker paused", "no postage", "by hand"]);
    expect(bag.stuck.map((i) => [name(i), i.status, i.over, i.lost])).toEqual([
      ["expired", "priced", "expired", null], ["taken down", "priced", "gone", null], ["leaky", "needs_manual", null, null], ["by hand, paused", "priced", null, "Preston Prints"], ["asking", "manual_requested", null, null], ["slicing", "slicing", null, null], ["being read", "analysing", null, null],
    ]);

    const same = (i: QuoteView | BagPrint) => ({
      id: i.id, status: i.status, title: i.title, over: i.over, lost: i.lost, quantity: i.quantity, materialId: i.materialId, colour: i.colour, delivery: i.delivery, destination: i.destination, size: i.part?.size, items: i.price?.itemsCents,
      printer: i.printer && [i.printer.makerName, i.printer.mat, i.printer.suburb, i.printer.isDemo], material: i.materials.find((m) => m.id === i.materialId)?.name, from: i.origin.kind, picture: i.origin.kind === "design" ? [i.origin.imagePath, i.origin.imageFileId] : null,
    });
    const pages = await Promise.all(all(bag).map((i) => quoteView(v, i.id, 0)));
    expect(all(bag).map(same)).toEqual(pages.map(same));
    for (const p of bag.parcels) if (p.prints.length === 1) expect([p.prints[0].price, p.timing]).toEqual([pages.find((x) => x.id === p.prints[0].id)!.price, pages.find((x) => x.id === p.prints[0].id)!.timing]);

    // Copies of one sort at a time, going to more and more places, so that nothing about a print can hide a query of its own.
    const grows: Record<string, number[]> = {}, level: Record<string, number[]> = {};
    for (const [sort, id] of Object.entries(ids)) {
      const [q] = await db.select().from(Q).where(eq(Q.id, id)), prices = await db.select().from(MQ).where(eq(MQ.quoteId, id)), counts: number[] = [];
      for (const n of [2, 12]) {
        await db.update(Q).set({ baggedAt: null });
        const made = await db.insert(Q).values(Array.from({ length: n }, (_, i) => ({ ...q, id: undefined, baggedAt: new Date(), destPostcode: String(3056 + Math.floor(i / 2)) }))).returning({ id: Q.id });
        if (prices.length) await db.insert(MQ).values(made.flatMap((x) => prices.map((p) => ({ ...p, id: undefined, quoteId: x.id }))));
        expect(all(await bagView(v))).toHaveLength(n);
        counts.push(await asked(() => bagView(v)));
      }
      level[sort] = [counts[0], counts[0]];
      grows[sort] = counts;
    }
    expect(grows).toEqual(level);
  }, 120_000);

  it("starts the slicer for the next maker when the one they chose is out, once", async () => {
    const { v, ids } = await everySort();
    await db.update(Q).set({ baggedAt: null });
    await db.update(Q).set({ baggedAt: new Date() }).where(eq(Q.id, ids["maker paused"]));
    // Coburg has made this part before, but never this strong.
    await db.update(Q).set({ strength: "strong" }).where(eq(Q.id, ids["maker paused"]));
    const runs = () => db.select({ status: S.status }).from(S).where(eq(S.strength, "strong"));
    expect(await runs()).toEqual([]);
    await bagView(v);
    await bagView(v);
    expect(await runs()).toEqual([{ status: "queued" }]);
  }, 60_000);

  it("adds up to what paying for all of it charges", async () => {
    const { v, ids } = await everySort();
    for (const n of ["maker paused", "no postage", "expired", "taken down", "leaky", "by hand, paused", "asking", "slicing", "being read"]) await setInBag(v, ids[n], false);
    const { parcels, payFor, stuck } = await bagView(v), total = add(parcels, (p) => add(p.prints, (i) => i.price!.totalCents));
    expect([parcels.map((p) => p.prints.length), payFor.length, stuck]).toEqual([[2, 1, 1, 1], 5, []]);
    await checkoutQuotes(v, { quoteIds: payFor, contact, shipTo: home, agreedTotalCents: total });
    const orders = await db.select().from(schema.orders).orderBy(schema.orders.id);
    expect(orders.map((o) => [o.title, o.totalCents])).toEqual(parcels.flatMap((p) => p.prints.map((i) => [i.title, i.price!.totalCents])));
    await pay(stripe, orders[0].checkoutId, { amount: total });
    await drain();
    expect((await db.select({ status: schema.orders.status }).from(schema.orders)).every((o) => o.status === "finding_maker")).toBe(true);
  }, 60_000);
});

it("asks once which of a maker's printers are saved", async () => {
  const a = await maker("Coburg Prints", "coburg vic"), b = await maker("Geelong Prints", "geelong vic"), v = visitor(), other = visitor();
  await db.insert(schema.savedItems).values([{ visitorId: v.visitorId, printerId: a.printerId }, { visitorId: other.visitorId, printerId: b.printerId }]);
  const many = [a.printerId, b.printerId, ...Array.from({ length: 30 }, () => crypto.randomUUID())];
  expect(await savedAmong(v, "printer", many)).toEqual(new Set([a.printerId]));
  expect([await isSaved(v, { kind: "printer", id: a.printerId }), await isSaved(v, { kind: "printer", id: b.printerId }), await isSaved(v, { kind: "design", id: a.printerId })]).toEqual([true, false, false]);
  expect([await asked(() => savedAmong(v, "printer", many)), await asked(() => savedAmong(v, "printer", many.slice(0, 2)))]).toEqual([1, 1]);
});

it("asks staff's list of makers to check the same for two as for eight, and shows what each charges for postage", async () => {
  const makers = await Promise.all(Array.from({ length: 8 }, (_, n) => maker(`Maker ${n}`, "coburg vic")));
  await saveShippingRates(makers[0].user.id, [{ ...POST, label: "Express", priceCents: 1500 }, { ...POST, priceCents: 800 }]);
  const waiting = (ids: string[]) => db.update(M).set({ status: "pending_review" }).where(inArray(M.id, ids));
  await waiting(makers.slice(0, 2).map((m) => m.id));
  const few = await asked(providersToCheck);
  await waiting(makers.map((m) => m.id));
  expect(await asked(providersToCheck)).toBe(few);
  const shown = (await providersToCheck()).makers;
  expect(shown).toHaveLength(8);
  // The rates they replaced stay on record and are not shown.
  expect(shown.find((x) => x.m.id === makers[0].id)!.rates.map((r) => r.priceCents)).toEqual([800, 1500]);
  expect(shown.find((x) => x.m.id === makers[7].id)!.rates.map((r) => r.priceCents)).toEqual([990]);
});
