import { eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import type { PriceBreakdown, Timing } from "../db/schema";
import type { ShippingOption } from "../delivery/shipping";
import { anySize, findPrinters } from "../matching/query";
import { add, samePostage } from "../orders/parcel";
import { withShipping } from "./pricing";
import { destOf, offerFrom, offerTogether, ratesFor, sizeOf, type Part, type Quote } from "./service";
import { forCustomer, type QuoteView } from "./view";

/** Prints that arrive together. The first one carries the postage for all of them. */
export type Parcel = { prints: { quote: Quote; price: PriceBreakdown }[]; timing: Timing | null };

type Member = { quote: Quote; part: Part; alone: ShippingOption };
type Box = { members: Member[]; shipping: ShippingOption; timing: Timing };

/** An option that promises nothing counts as the slowest. */
const slowest = (o: ShippingOption) => o.transit?.max ?? 99;

/**
 * Sorts priced prints into parcels. Prints by one maker for one address share a parcel when one of that maker's postage
 * options takes them all, is as fast as each was going to be, and costs no more than posting them apart.
 * Collections need no parcel, and a price worked out by hand already includes its own postage.
 */
export async function intoParcels(quotes: Quote[]): Promise<Parcel[]> {
  const boxes = new Map<Quote, Box>();
  for (const near of await neighbours(quotes)) {
    const rates = (await ratesFor([near[0].part.candidate.makerId])).get(near[0].part.candidate.makerId) ?? [], dest = destOf(near[0].quote);
    const members = (await Promise.all(near.map(async ({ quote, part }) => {
      const alone = await offerFrom({ ...part, method: "ship", shippingId: quote.shippingRateId, dest, rates });
      return alone && { quote, part, alone: alone.shipping };
    }))).filter((m): m is Member => !!m);
    const together = async (them: Member[]): Promise<Box | null> => {
      const hurry = Math.min(...them.map((m) => slowest(m.alone)));
      const t = await offerTogether({ parts: them.map((m) => m.part), method: "ship", dest, rates, choose: (ways) => ways.find((o) => slowest(o) <= hurry) });
      return t && { members: them, shipping: t.shipping, timing: t.timing };
    };
    const packed: Box[] = [];
    const all = members.length > 1 ? await together(members) : null;
    if (all && all.shipping.priceCents <= add(members, (m) => m.alone.priceCents)) packed.push(all);
    // Too much for one parcel, so each print joins the first one that still has room.
    else for (const m of members) {
      let home = -1, bigger: Box | null = null;
      for (let i = 0; i < packed.length && home < 0; i++) {
        bigger = await together([...packed[i].members, m]);
        if (bigger && bigger.shipping.priceCents <= packed[i].shipping.priceCents + m.alone.priceCents) home = i;
      }
      if (home >= 0) packed[home] = bigger!;
      else packed.push({ members: [m], shipping: m.alone, timing: m.quote.timing! });
    }
    for (const box of packed) if (box.members.length > 1) for (const m of box.members) boxes.set(m.quote, box);
  }

  const out: Parcel[] = [], done = new Set<Box>();
  for (const quote of quotes) {
    const box = boxes.get(quote);
    if (!box) out.push({ prints: [{ quote, price: quote.price! }], timing: quote.timing });
    else if (!done.has(box)) {
      done.add(box);
      const { label, source, priceCents } = box.shipping, lead = box.members[0].quote.title;
      out.push({ timing: box.timing, prints: box.members.map((m, n) => ({ quote: m.quote, price: withShipping(m.quote.price!, n ? { priceCents: 0, label: samePostage(lead), source } : { priceCents, label, source }) })) });
    }
  }
  return out;
}

/** The same for prints on a page: each one with the postage it will really carry, and the parcel's own dates. */
export async function parcelsOf(views: QuoteView[]): Promise<{ prints: QuoteView[]; timing: Timing | null }[]> {
  const rows = views.length ? await db.select().from(schema.quotes).where(inArray(schema.quotes.id, views.map((v) => v.id))) : [];
  const parcels = await intoParcels(views.flatMap((v) => rows.filter((q) => q.id === v.id && q.price)));
  return parcels.map(({ prints, timing }) => ({ timing, prints: prints.map(({ quote, price }) => ({ ...views.find((v) => v.id === quote.id)!, price: forCustomer(price) })) }));
}

/** Prints that could share a parcel: two or more from one maker, going to one place. */
async function neighbours(quotes: Quote[]): Promise<{ quote: Quote; part: Part }[][]> {
  const could = quotes.filter((q) => q.status === "priced" && q.basis === "sliced" && q.delivery === "ship" && q.printerId && q.sliceId && destOf(q));
  if (could.length < 2) return [];
  const facts = await db.select({ id: schema.quotes.id, slice: schema.slices, a: schema.modelAnalyses }).from(schema.quotes).innerJoin(schema.slices, eq(schema.slices.id, schema.quotes.sliceId))
    .innerJoin(schema.modelAnalyses, eq(schema.modelAnalyses.fileId, schema.quotes.modelFileId)).where(inArray(schema.quotes.id, could.map((q) => q.id)));
  const found = await Promise.all(could.map(async (quote) => {
    const f = facts.find((x) => x.id === quote.id), [candidate] = await findPrinters({ need: anySize(quote.materialId), printerId: quote.printerId!, ignoreCapacity: true, limit: 1 });
    return f && candidate ? { quote, part: { candidate, slice: f.slice, size: sizeOf(f.a), quantity: quote.quantity } } : null;
  }));
  const sorted = Map.groupBy(found.filter((x) => x !== null), ({ quote, part }) => `${part.candidate.makerId} ${quote.destState} ${quote.destPostcode}`);
  return [...sorted.values()].filter((g) => g.length > 1);
}
