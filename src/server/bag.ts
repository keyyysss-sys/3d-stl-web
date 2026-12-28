import { and, desc, eq, inArray, isNotNull, or, type SQL } from "drizzle-orm";
import { BAG_LIMIT } from "./auth/cookies";
import { db, schema } from "./db";
import type { Timing } from "./db/schema";
import { Refused } from "./errors";
import type { Viewer } from "./files/service";
import { anySize, chosenPrinters, findPrintersEach } from "./matching/query";
import { intoParcels } from "./quotes/parcels";
import { destOf, getQuote, linkedQuotes, mustBeListed, offerFrom, ratesFor, sizeOf, slicesFor } from "./quotes/service";
import { forCustomer, type PrinterCard, type QuoteView } from "./quotes/view";

const { quotes: Q, modelAnalyses: A, designs: D, materials: Mt, manualQuotes: H, printers: P, makers: M } = schema;
function mine(v: Viewer): SQL | undefined {
  const linked = linkedQuotes(v);
  return or(v.userId ? eq(Q.userId, v.userId) : undefined, v.visitorId ? eq(Q.visitorId, v.visitorId) : undefined, linked.length ? inArray(Q.id, linked) : undefined);
}
const bagged = and(isNotNull(Q.baggedAt), inArray(Q.status, ["analysing", "slicing", "priced", "needs_manual", "manual_requested"]));

/** What is in the bag. It lives in the database, so it is still there tomorrow or after signing in. */
export async function bagIds(v: Viewer): Promise<string[]> {
  const theirs = mine(v);
  if (!theirs) return [];
  const rows = await db.select({ id: Q.id }).from(Q).where(and(theirs, bagged)).orderBy(desc(Q.baggedAt)).limit(BAG_LIMIT);
  return rows.map((r) => r.id);
}

/** What the bag shows of a print. The rest is on the print's own page. */
export type BagPrint = Pick<QuoteView, "id" | "status" | "title" | "over" | "lost" | "quantity" | "materialId" | "colour" | "delivery" | "destination" | "price"> & {
  part: Pick<NonNullable<QuoteView["part"]>, "size"> | null; printer: Pick<PrinterCard, "makerName" | "mat" | "suburb" | "isDemo"> | null; materials: { id: string; name: string }[];
  origin: { kind: "design"; imagePath: string | null; imageFileId: string | null } | { kind: "upload" | "project" };
};
/** Prints that arrive together, each with the postage it will really carry, and the parcel's own dates. */
export type BagParcel = { prints: BagPrint[]; timing: Timing | null };

/** Everything the bag shows, in the same number of queries however much is in it. It says of each print what `quoteView` says on the print's own page. */
export async function bagView(v: Viewer): Promise<{ parcels: BagParcel[]; stuck: BagPrint[]; payFor: string[] }> {
  const theirs = mine(v);
  if (!theirs) return { parcels: [], stuck: [], payFor: [] };
  const rows = (await db.select({ q: Q, a: A, d: { status: D.status, imagePath: D.imagePath, imageFileId: D.imageFileId }, material: Mt.name, byHand: M.displayName }).from(Q)
    .innerJoin(Mt, eq(Mt.id, Q.materialId)).leftJoin(A, eq(A.fileId, Q.modelFileId)).leftJoin(D, eq(D.id, Q.designId))
    .leftJoin(H, and(eq(H.quoteId, Q.id), eq(H.printerId, Q.printerId))).leftJoin(P, eq(P.id, H.printerId)).leftJoin(M, eq(M.id, P.makerId))
    .where(and(theirs, bagged)).orderBy(desc(Q.baggedAt)).limit(BAG_LIMIT))
    .map((r) => ({ ...r, size: r.a?.status === "ready" ? sizeOf(r.a) : null, gone: !!r.q.designId && r.d?.status !== "published", manual: r.q.basis === "manual" }));

  // Whether the maker behind each price could still do it. A price from the slicer moves to somebody else by itself, and one worked out by hand is lost.
  const open = rows.flatMap((r) => (r.a && r.size && !r.gone ? [{ ...r, a: r.a, size: r.size }] : []));
  const sliced = open.filter((r) => !r.manual && !["needs_manual", "manual_requested"].includes(r.q.status)), hand = open.filter((r) => r.manual && r.byHand);
  const need = ({ q, size }: (typeof open)[number]) => ({ size, materialId: q.materialId, autoOrient: q.autoOrient });
  const picked = [...sliced, ...hand].filter((r) => r.q.printerId);
  const chosen = await chosenPrinters(picked.map((r) => ({ need: r.manual ? anySize(r.q.materialId) : need(r), method: r.manual ? r.q.delivery : null, excludeUserId: r.q.userId, printerId: r.q.printerId! })));
  const makers = new Map(picked.flatMap((r, n) => (chosen[n] ? [[r.q.id, chosen[n]]] : [])));
  // Where the maker is out, the slicer starts on the next nearest one's printer now, so that paying does not have to wait for it.
  const without = sliced.filter((r) => !makers.has(r.q.id)), next = await findPrintersEach(without.map((r) => ({ need: need(r), from: destOf(r.q), excludeUserId: r.q.userId, quoteIds: rows.map((x) => x.q.id), method: r.q.delivery, limit: 1 })));
  const parts = sliced.flatMap((r) => { const c = makers.get(r.q.id) ?? next[without.indexOf(r)]?.[0]; return c ? [{ ...r, c }] : []; });
  const [slices, rates] = await Promise.all([slicesFor(parts, v.from), ratesFor([...makers.values()].map((c) => c.makerId))]);
  await Promise.all(parts.map(async ({ q, size, c }, n) => {
    const slice = slices[n];
    if (slice?.status === "failed" || (slice?.status === "done" && makers.has(q.id) && !(await offerFrom({ candidate: c, slice, size, quantity: q.quantity, method: q.delivery, shippingId: q.shippingRateId, dest: destOf(q), rates: rates.get(c.makerId) ?? [] })))) makers.delete(q.id);
  }));

  const prints = rows.map(({ q, size, gone, d, material, manual, byHand }): BagPrint => {
    const c = makers.get(q.id), dest = destOf(q);
    return {
      id: q.id, status: q.status, title: q.title, over: gone ? "gone" : q.expiresAt < new Date() ? "expired" : null, lost: manual && size && !gone && !c ? (byHand ?? "This maker") : null,
      quantity: q.quantity, materialId: q.materialId, colour: q.colour, delivery: q.delivery, destination: dest && { suburb: dest.suburb, state: dest.state, postcode: dest.postcode }, price: q.price && forCustomer(q.price),
      part: size && { size }, printer: c ? { makerName: c.makerName, mat: c.mat, suburb: c.suburb, isDemo: c.isDemo } : null, materials: [{ id: q.materialId, name: material }],
      origin: q.designId ? { kind: "design", imagePath: d?.imagePath ?? null, imageFileId: gone ? null : (d?.imageFileId ?? null) } : { kind: q.projectId ? "project" : "upload" },
    };
  });
  const ready = prints.filter((i) => i.status === "priced" && i.price && !i.over && !i.lost);
  const parcels = await intoParcels(rows.flatMap((r) => (ready.some((i) => i.id === r.q.id) ? [r.q] : [])));
  return {
    parcels: parcels.map(({ prints: inside, timing }) => ({ timing, prints: inside.map(({ quote, price }) => ({ ...ready.find((i) => i.id === quote.id)!, price: forCustomer(price) })) })),
    stuck: prints.filter((i) => !ready.includes(i)), payFor: ready.map((i) => i.id),
  };
}

export async function setInBag(v: Viewer, quoteId: string, inBag: boolean): Promise<void> {
  const q = await getQuote(v, quoteId);
  if (inBag && q.status !== "priced") throw new Refused("Wait for the price before adding this to your bag.", 409);
  if (inBag) await mustBeListed(q);
  if (inBag && (await bagIds(v)).length >= BAG_LIMIT) throw new Refused(`Your bag holds up to ${BAG_LIMIT} prints. Order these first, or remove one.`);
  await db.update(Q).set({ baggedAt: inBag ? new Date() : null }).where(eq(Q.id, q.id));
}
