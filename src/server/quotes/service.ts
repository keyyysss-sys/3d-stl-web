import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { closest } from "../../lib/colour";
import { db, schema, type Conn } from "../db";
import type { PriceBreakdown, Timing } from "../db/schema";
import { arrivalWindow, readyDay, type State } from "../delivery/calendar";
import { parcelFor } from "../delivery/parcel";
import { shippingOptions, type ShippingOption } from "../delivery/shipping";
import { env } from "../env";
import { Refused } from "../errors";
import { listedOf } from "../files/listed";
import { getFile, ownsFile, startAnalysis, type Viewer } from "../files/service";
import { enqueue, hurry, lineFor, soon } from "../jobs/queue";
import { keyFits, keyFor } from "../keys";
import { closeEarlierAttempts } from "../orders/attempts";
import { O } from "../orders/core";
import { fits } from "../matching/eligibility";
import { anySize, findPrinters, type Candidate } from "../matching/query";
import { originalOf, resizedCopy, UNITS, type Unit } from "../mesh/resize";
import { NOZZLE_MM } from "../slicing/manifest";
import { overridesFor } from "../slicing/orca";
import { ensureSlice, type Slice } from "../slicing/service";
import { journeyOf, track } from "../track";
import { priceSliced } from "./pricing";

export type Quote = typeof schema.quotes.$inferSelect;
export type Destination = { suburb: string; state: State; postcode: string; lat: number; lng: number; precision: "address" | "device" | "locality" };
const Q = schema.quotes;

/** The link in an email about a price. It opens on any device, because people upload on a laptop and read their email on a phone. */
export const quoteLink = (id: string) => `${env().APP_URL}/q/${id}/${keyFor("quote", id)}`;
/** The prices this browser may open because somebody followed such a link. */
export const linkedQuotes = (v: Viewer) => Object.entries(v.orderKeys ?? {}).filter(([id, key]) => id.length === 36 && keyFits("quote", id, key)).map(([id]) => id);
const ownsQuote = (q: Pick<Quote, "id" | "userId" | "visitorId">, v: Viewer) => (!!v.userId && q.userId === v.userId) || (!!v.visitorId && q.visitorId === v.visitorId) || (!!v.orderKeys?.[q.id] && keyFits("quote", q.id, v.orderKeys[q.id]));

/** Until when a price given at this moment is good. */
export const heldUntil = (from = new Date()) => new Date(from.getTime() + POLICY.quoteDays * 86_400_000);

/** Several at once, in the order asked for. */
export async function getQuotes(viewer: Viewer, ids: string[]): Promise<Quote[]> {
  const rows = ids.length ? await db.select().from(Q).where(inArray(Q.id, ids)) : [];
  return ids.map((id) => {
    const q = rows.find((r) => r.id === id);
    if (!q || !(ownsQuote(q, viewer) || viewer.staff)) throw new Refused("We could not find that quote.", 404);
    return q;
  });
}
export const getQuote = async (viewer: Viewer, id: string): Promise<Quote> => (await getQuotes(viewer, [id]))[0];

/** A design that was taken down cannot be ordered, whatever price somebody still has for it. For several prints, give the designs `listedOf` found. */
export async function mustBeListed(q: Pick<Quote, "designId" | "title">, listed?: Set<string>): Promise<void> {
  if (q.designId && !(listed ?? (await listedOf([q.designId]))).has(q.designId)) throw new Refused(`${q.title} is no longer listed, so it cannot be ordered.`, 409);
}

type Start = { fileId: string } | { designId: string } | { projectId: string } | { /** An earlier print of an upload or a finished project. Whoever calls has checked that this person may have it. */ again: Quote };

/**
 * Starts a quote from an uploaded file, a library design or a finished design project. No account needed.
 * Starting from a maker's page asks for their printer first; if it cannot do the job, the nearest one is used.
 */
export async function createQuote(viewer: Viewer, from: Start, dest: Destination | null, printerId?: string): Promise<string> {
  if (!viewer.visitorId) throw new Refused("Please allow cookies so we can keep your quote.");
  let base: Pick<typeof Q.$inferInsert, "title" | "modelFileId" | "materialId" | "strength" | "supports" | "autoOrient" | "designId" | "projectId">;
  if ("fileId" in from) {
    const f = await getFile(from.fileId);
    if (!f || f.status !== "stored" || !ownsFile(f, viewer)) throw new Refused("We could not find that upload.", 404);
    // Strangers' files arrive lying any way up, so the slicer picks the side and adds supports if needed.
    base = { title: f.filename.replace(/\.\w+$/, ""), modelFileId: f.id, materialId: "pla", strength: "everyday", supports: true, autoOrient: true };
  } else if ("designId" in from) {
    const [d] = await db.select({ d: schema.designs, pays: schema.licences.allowsPaidPrinting }).from(schema.designs)
      .innerJoin(schema.licences, eq(schema.licences.id, schema.designs.licenceId)).where(and(eq(schema.designs.id, from.designId), eq(schema.designs.status, "published")));
    if (!d) throw new Refused("That design is no longer listed.", 404);
    if (!d.pays) throw new Refused("This design's licence does not allow paid printing.", 403);
    if (!d.d.modelFileId) throw new Refused("This listing has no file we can print from.", 409);
    base = { title: d.d.title, designId: d.d.id, modelFileId: d.d.modelFileId, materialId: d.d.defaultMaterialId ?? "pla", strength: d.d.defaultStrength, supports: d.d.needsSupports, autoOrient: false };
  } else if ("again" in from) {
    const { title, projectId, modelFileId, materialId, strength, supports, autoOrient } = from.again;
    base = { title, projectId, modelFileId, materialId, strength, supports, autoOrient };
  } else {
    const [p] = await db.select({ p: schema.projects, r: schema.designRequests }).from(schema.projects).innerJoin(schema.designRequests, eq(schema.designRequests.id, schema.projects.requestId)).where(eq(schema.projects.id, from.projectId));
    if (!p || !((viewer.userId && p.r.userId === viewer.userId) || p.r.visitorId === viewer.visitorId)) throw new Refused("We could not find that project.", 404);
    if (!p.p.approvedFileId) throw new Refused("Approve the finished design first, then it can be printed.", 409);
    base = { title: p.r.title, projectId: p.p.id, modelFileId: p.p.approvedFileId, materialId: "pla", strength: "everyday", supports: true, autoOrient: true };
  }
  const [q] = await db.transaction(async (tx) => {
    const file = await getFile(base.modelFileId, tx);
    await startAnalysis(tx, file!, { from: viewer.from });
    return tx.insert(Q).values({
      ...base, visitorId: viewer.visitorId!, userId: viewer.userId, ...(printerId && { printerId, printerPinned: true }), expiresAt: heldUntil(),
      ...(dest && { destSuburb: dest.suburb, destState: dest.state, destPostcode: dest.postcode, destLat: dest.lat, destLng: dest.lng, destPrecision: dest.precision }),
    }).returning({ id: Q.id });
  });
  await refreshQuote(q.id, viewer.from);
  return q.id;
}

/**
 * The same print with the same settings at today's price, for somebody who may open the order it came from.
 * If they are still on the price they left, that is where they go. A listed design has to be listed still.
 */
export async function repeatQuote(viewer: Viewer, q: Quote, here: Destination | null): Promise<string> {
  if (ownsQuote(q, viewer) && !["ordered", "expired"].includes(q.status) && q.expiresAt > new Date()) return q.id;
  const id = await createQuote(viewer, q.designId ? { designId: q.designId } : { again: q }, here);
  await updateQuote(viewer, id, {
    quantity: q.quantity, materialId: q.materialId, colour: q.colour, quality: q.quality, strength: q.strength, supports: q.supports, delivery: q.delivery,
    ...(q.destLat !== null && q.destLng !== null && { destination: { suburb: q.destSuburb!, state: q.destState!, postcode: q.destPostcode!, lat: q.destLat, lng: q.destLng, precision: q.destPrecision ?? "locality" } }),
  });
  return id;
}

/**
 * Deletes a price somebody no longer wants, with the suburb in it. The file they sent for it goes too, unless something else of
 * theirs still needs it. A payment page that is open for it closes first.
 */
export async function removeQuote(viewer: Viewer, id: string): Promise<void> {
  const q = await getQuote({ ...viewer, staff: false }, id);
  if (q.status === "ordered") throw new Refused("You have ordered this, so it stays with your order.", 409);
  await closeEarlierAttempts({ quoteIds: [id] });
  await db.transaction(async (tx) => {
    const [now] = await tx.select({ status: Q.status }).from(Q).where(eq(Q.id, id)).for("update");
    if (!now) return;
    if (now.status === "ordered") throw new Refused("You have ordered this, so it stays with your order.", 409);
    const { rowCount } = await tx.delete(Q).where(and(eq(Q.id, id), sql`not exists (select 1 from orders o where o.quote_id = ${Q.id})`));
    // A payment they backed out of still points at it until that is tidied up.
    if (!rowCount) await tx.update(Q).set({ status: "expired", userId: null, visitorId: randomUUID(), baggedAt: null, destSuburb: null, destPostcode: null, destLat: null, destLng: null, askEmail: null, askNote: "" }).where(eq(Q.id, id));
    // With nobody's name on it, the daily tidy-up deletes it as soon as nothing points at it.
    await tx.execute(sql`update files f set owner_id = null, visitor_id = null where f.id = ${q.modelFileId} and f.purpose = 'model'
      and ((f.owner_id is not null and f.owner_id = ${viewer.userId}) or (f.visitor_id is not null and f.visitor_id = ${viewer.visitorId}))
      and not exists (select 1 from quotes o where o.model_file_id = f.id and o.id <> ${id}) and not exists (select 1 from designs where model_file_id = f.id)
      and not exists (select 1 from design_request_files where file_id = f.id) and not exists (select 1 from message_files where file_id = f.id)`);
  });
}

export type QuotePatch = Partial<Pick<Quote, "quantity" | "materialId" | "colour" | "quality" | "strength" | "supports" | "printerId" | "delivery" | "shippingRateId">> & { destination?: Destination };

/**
 * The only way a customer's change reaches a price. A payment page that is open for it closes first, or they would pay for what it was and
 * get what they have made of it since.
 */
export async function change(id: string, set: Partial<typeof Q.$inferInsert>, also?: (tx: Conn) => Promise<unknown>): Promise<Quote> {
  await closeEarlierAttempts({ quoteIds: [id] });
  return db.transaction(async (tx) => {
    const [q] = await tx.select({ status: Q.status }).from(Q).where(eq(Q.id, id)).for("update");
    if (q?.status === "ordered") throw new Refused("This quote has already been ordered.", 409);
    if (!q || (await tx.$count(O, and(eq(O.quoteId, id), eq(O.status, "awaiting_payment"))))) throw new Refused("You are paying for this in another tab. Close that page first, then change it here.", 409);
    await also?.(tx);
    return (await tx.update(Q).set(set).where(eq(Q.id, id)).returning())[0];
  });
}

const JOB = ["quantity", "materialId", "colour", "quality", "strength", "supports", "delivery"] as const;

/** Applies one change and reprices. Choosing a printer pins it until it can no longer do the job. */
export async function updateQuote(viewer: Viewer, id: string, patch: QuotePatch, /** The same part in another size. */ modelFileId?: string): Promise<Quote> {
  const q = await getQuote(viewer, id);
  if (q.status === "ordered") throw new Refused("This quote has already been ordered.", 409);
  await mustBeListed(q);
  const { destination: d, ...rest } = patch;
  // Colour is the one thing that can change without asking again, as long as this maker has it on the shelf.
  if (q.basis === "manual" && rest.colour && Object.keys(patch).length === 1) {
    const [c] = await findPrinters({ need: anySize(q.materialId), printerId: q.printerId!, ignoreCapacity: true, limit: 1 });
    if (!c?.colours.some((x) => x.name === rest.colour)) throw new Refused("This maker does not have that colour.", 409);
    return change(id, { colour: rest.colour });
  }
  // Back to the other prices. The job is the same, so whoever has not answered yet still can.
  if (q.basis === "manual" && rest.printerId === null && Object.keys(patch).length === 1) {
    return change(id, { status: "manual_requested", basis: null, price: null, timing: null, printerId: null, printerPinned: false, expiresAt: heldUntil() }, (tx) => askSoon(tx, id));
  }
  // A price a maker worked out by hand was for the job as it stood. Change the job and they have to be asked again.
  const another = d || modelFileId || JOB.some((k) => rest[k] !== undefined && rest[k] !== q[k]);
  await change(id, {
    ...rest, ...(modelFileId && { modelFileId }),
    ...(rest.printerId !== undefined && { printerPinned: rest.printerId !== null }),
    ...(rest.delivery && rest.shippingRateId === undefined && { shippingRateId: null }),
    // A new address means the nearest printer may have changed.
    ...(d && { destSuburb: d.suburb, destState: d.state, destPostcode: d.postcode, destLat: d.lat, destLng: d.lng, destPrecision: d.precision, shippingRateId: null }),
    basis: null, price: null, timing: null, sliceId: null, status: "slicing", problem: null, expiresAt: heldUntil(),
  }, async (tx) => { if (another) await tx.delete(schema.manualQuotes).where(eq(schema.manualQuotes.quoteId, id)); });
  return refreshQuote(id, viewer.from);
}

/** Reads an uploaded file in another unit, then prices it again. Listed designs and finished projects already have a known size. */
export async function setUnits(viewer: Viewer, id: string, unit: Unit): Promise<Quote> {
  const q = await getQuote(viewer, id);
  if (q.status === "ordered") throw new Refused("This quote has already been ordered.", 409);
  if (q.designId || q.projectId) throw new Refused("This part already has a size.", 409);
  const original = await originalOf(db, (await getFile(q.modelFileId))!);
  const file = await resizedCopy(db, original, UNITS[unit], `${{ mm: "millimetres", cm: "centimetres", in: "inches", m: "metres" }[unit]}`);
  return updateQuote(viewer, id, {}, file.id);
}

export type Analysis = typeof schema.modelAnalyses.$inferSelect;
export const sizeOf = (a: Analysis) => [a.sizeX!, a.sizeY!, a.sizeZ!] as [number, number, number];
export const destOf = (q: Quote) => (q.destLat !== null && q.destLng !== null ? { lat: q.destLat, lng: q.destLng, state: q.destState!, postcode: q.destPostcode!, suburb: q.destSuburb! } : null);

/** Books a look at who is working out a price for this part by hand. */
export const askSoon = (conn: Conn, quoteId: string) => enqueue(conn, "quote.ask", { quoteId }, { dedupeKey: `quote-ask:${quoteId}` });

/** A maker can go away, run out of a plastic or be suspended after naming a price. These are the ones who could still do the job. */
export const ableNow = (q: Quote, printerIds: string[], conn: Conn = db): Promise<Candidate[]> =>
  findPrinters({ need: anySize(q.materialId), method: q.delivery, from: destOf(q), excludeUserId: q.userId, printerIds, ignoreCapacity: true, limit: printerIds.length }, conn);

/** Makers who could work out a price for this part by hand, nearest first, each with one printer. The page counts them before it promises anything. */
export async function couldPrice(q: Quote, notAgain: string[] = [], conn: Conn = db): Promise<Candidate[]> {
  const found = await findPrinters({ need: anySize(q.materialId), method: q.delivery, from: destOf(q), excludeUserId: q.userId, excludeMakers: notAgain, limit: 30 }, conn);
  return found.filter((c, n) => found.findIndex((x) => x.makerId === c.makerId) === n);
}

/** The slice for this part on this printer model. If the slicer's own orientation fails, tries the part as uploaded. */
export async function sliceFor(conn: Conn, q: Quote, a: Analysis, c: Pick<Candidate, "modelId" | "usable">, o: { compare?: boolean; from?: string } = {}): Promise<Slice | null> {
  const config = { meshFileId: a.meshFileId!, modelId: c.modelId, materialId: q.materialId, quality: q.quality, strength: q.strength, supports: q.supports };
  const slice = await ensureSlice(conn, { ...config, autoOrient: q.autoOrient }, o);
  return slice?.status === "failed" && q.autoOrient && fits(sizeOf(a), c.usable, false) ? ensureSlice(conn, { ...config, autoOrient: false }, o) : slice;
}

/**
 * `sliceFor` for many parts in a fixed number of queries. It works out the key `ensureSlice` files each run under and reads them all
 * together. A run that is not there yet is left to `sliceFor`, which starts it.
 */
export async function slicesFor(parts: { q: Quote; a: Analysis; c: Pick<Candidate, "modelId" | "usable">; /** One to compare with, and not the one they are waiting for. */ compare?: boolean }[], from?: string): Promise<(Slice | null)[]> {
  if (!parts.length) return [];
  const P = schema.slicerProfiles, F = schema.files, S = schema.slices;
  const [profiles, meshes] = await Promise.all([
    db.select({ kind: P.kind, modelId: P.modelId, quality: P.quality, materialId: P.materialId, sha256: P.sha256 }).from(P).where(and(inArray(P.modelId, parts.map((p) => p.c.modelId)), eq(P.nozzleMm, NOZZLE_MM), eq(P.isCurrent, true))),
    db.select({ id: F.id, sha256: F.sha256 }).from(F).where(inArray(F.id, parts.map((p) => p.a.meshFileId!))),
  ]);
  const keyOf = ({ q, a, c }: (typeof parts)[number], autoOrient: boolean) => {
    const its = profiles.filter((p) => p.modelId === c.modelId);
    const made = [meshes.find((m) => m.id === a.meshFileId), its.find((p) => p.kind === "machine"), its.find((p) => p.kind === "process" && p.quality === q.quality), its.find((p) => p.kind === "filament" && p.materialId === q.materialId)].map((x) => x?.sha256);
    return made.every((x) => x) ? createHash("sha256").update([...made, JSON.stringify(overridesFor({ strength: q.strength, supports: q.supports })), autoOrient].join("|")).digest("hex") : null;
  };
  const keys = parts.map((p) => ({ first: keyOf(p, p.q.autoOrient), flat: keyOf(p, false) }));
  const found = await db.select().from(S).where(inArray(S.key, keys.flatMap((k) => (k.first && k.flat ? [k.first, k.flat] : []))));
  const slices = await Promise.all(parts.map(async ({ q, a, c, compare }, n) => {
    if (!keys[n].first) return null;
    const first = found.find((s) => s.key === keys[n].first);
    return (first?.status === "failed" && q.autoOrient && fits(sizeOf(a), c.usable, false) ? found.find((s) => s.key === keys[n].flat) : first) ?? sliceFor(db, q, a, c, { compare, from });
  }));
  const queued = (compare: boolean) => slices.flatMap((s, n) => (s?.status === "queued" && !!parts[n].compare === compare ? `slice:${s.id}` : []));
  const first = queued(false);
  if (first.length) await hurry(db, first, from);
  await soon(db, queued(true).filter((k) => !first.includes(k)));
  return slices;
}

export async function ratesFor(makerIds: string[], conn: Conn = db) {
  if (!makerIds.length) return new Map<string, Rate[]>();
  const rows = await conn.select().from(schema.makerShippingRates).where(inArray(schema.makerShippingRates.makerId, makerIds));
  return Map.groupBy(rows, (r) => r.makerId);
}

type Rate = typeof schema.makerShippingRates.$inferSelect;
export type Part = { candidate: Candidate; slice: Slice; size: [number, number, number]; quantity: number };
type Sending = { method: "ship" | "collect"; dest: { state: State; postcode: string } | null; rates: Rate[]; now?: Date };

/**
 * What one maker would charge to make these and send them in one parcel, and when. The first print carries the postage.
 * `choose` picks from the ways to send it, cheapest first.
 */
export async function offerTogether(i: Sending & { parts: Part[]; choose?: (cheapestFirst: ShippingOption[]) => ShippingOption | undefined }): Promise<{ prices: PriceBreakdown[]; timing: Timing; shipping: ShippingOption; options: ShippingOption[] } | null> {
  const from = i.parts[0].candidate, now = i.now ?? new Date();
  const options = await shippingOptions(i.rates, from, parcelFor(i.parts.map((p) => ({ size: p.size, grams: p.slice.filamentGrams!, copies: p.quantity }))), i.dest);
  const mine = options.filter((o) => o.method === i.method), shipping = i.choose ? i.choose(mine) : mine[0];
  if (!shipping) return null;
  const prices = i.parts.map((p, n) => priceSliced({
    grams: p.slice.filamentGrams!, printSeconds: p.slice.printSeconds!, quantity: p.quantity, rates: p.candidate.rates, gstRegistered: from.gstRegistered, feeBps: env().PLATFORM_FEE_BPS,
    shipping: { priceCents: n ? 0 : shipping.priceCents, label: shipping.label, source: shipping.source },
  }));
  const ready = readyDay(now, from.hours, i.parts.map((p, n) => ({ printerId: p.candidate.printerId, queueHours: p.candidate.queueHours, printSeconds: prices[n].printSeconds })));
  const arrival = shipping.transit && i.dest ? arrivalWindow(ready.day, shipping.transit, i.dest.state) : null, collect = shipping.method === "collect" ? ready.day : null;
  const timing: Timing = {
    dispatchBy: ready.day, arriveFrom: arrival?.from ?? collect, arriveTo: arrival?.to ?? collect,
    transitSource: collect ? "collect" : shipping.transit ? (shipping.source as "maker" | "auspost") : null, productionDays: ready.productionDays, queueHours: Math.round(ready.queueHours * 10) / 10,
  };
  return { prices, timing, shipping, options };
}

/** Price, postage and dates for one print on one printer, from a finished slice. */
export async function offerFrom(i: Sending & Part & { shippingId?: string | null }): Promise<{ price: PriceBreakdown; timing: Timing; shipping: ShippingOption; options: ShippingOption[] } | null> {
  const t = await offerTogether({ ...i, parts: [i], choose: (mine) => mine.find((o) => o.id === i.shippingId) ?? mine[0] });
  return t && { price: t.prices[0], timing: t.timing, shipping: t.shipping, options: t.options };
}

export const PROBLEMS = {
  unreadable: "We could not read this file.",
  blocked: "This model needs a person to look at it before anyone can price it.",
  noPrinter: "No available printer can make this part in that material right now.",
  noCollection: "None of the makers who can print this offer collection right now.",
  noShipping: "None of the makers who can print this can post it to you right now.",
  notSliced: "The slicer could not prepare this part on that printer.",
} as const;

type Outcome = Partial<Quote> & { status: Quote["status"] };

/**
 * Works out where a quote stands and moves it forward one step. Safe to call at any time from the
 * web server or a worker. If the customer changed something meanwhile, the stale answer is dropped.
 */
export async function refreshQuote(id: string, /** Stands for the address of whoever is asking. */ from?: string): Promise<Quote> {
  for (let attempt = 0; ; attempt++) {
    const [q] = await db.select().from(Q).where(eq(Q.id, id));
    if (!q) throw new Refused("We could not find that quote.", 404);
    if (["ordered", "expired", "manual_requested"].includes(q.status) || q.basis === "manual") return q;
    const next = await evaluate(q, from);
    const [saved] = await db.update(Q).set(next).where(and(eq(Q.id, id), ne(Q.status, "ordered"), sql`date_trunc('milliseconds', ${Q.updatedAt}) = ${q.updatedAt.toISOString()}::timestamptz`)).returning();
    if (saved) {
      if (saved.status === "priced" && q.status !== "priced") await track(saved.visitorId, "quote_priced", journeyOf(saved), saved.id);
      return saved;
    }
    if (attempt >= 4) throw new Refused("This price is changing in another tab right now. Try again in a moment.", 409);
  }
}

/** What the slicer and the makers' own rates make of it right now. Saves nothing. */
export async function evaluate(q: Quote, from?: string): Promise<Outcome> {
  const [a] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.modelFileId));
  if (!a || a.status === "queued" || a.status === "running") return { status: "analysing" };
  if (a.status === "failed") return { status: "needs_manual", problem: a.error ?? PROBLEMS.unreadable };
  const blocking = a.issues.find((i) => i.severity === "blocking");
  if (blocking) return { status: "needs_manual", problem: blocking.message };

  const size = sizeOf(a);
  const dest = destOf(q);
  const search = { need: { size, materialId: q.materialId, autoOrient: q.autoOrient }, method: q.delivery, from: dest, excludeUserId: q.userId, quoteIds: [q.id] };
  const chosen = q.printerPinned && q.printerId ? (await findPrinters({ ...search, printerId: q.printerId, limit: 1 }))[0] : undefined;
  const nearest = chosen ? [chosen] : await findPrinters({ ...search, limit: 5 });
  if (!nearest.length) {
    const [other] = await findPrinters({ ...search, method: q.delivery === "ship" ? "collect" : "ship", limit: 1 });
    return { status: "needs_manual", problem: !other ? PROBLEMS.noPrinter : q.delivery === "ship" ? PROBLEMS.noShipping : PROBLEMS.noCollection, printerId: null, printerPinned: false };
  }

  const rates = await ratesFor(nearest.map((c) => c.makerId));
  const [design] = q.designId && !q.colour ? await db.select({ shown: schema.designs.shownColour }).from(schema.designs).where(eq(schema.designs.id, q.designId)) : [];
  // Keep what the customer picked. Otherwise start with the colour in the picture, if this maker has it.
  const colourFrom = (c: Candidate) => c.colours.find((x) => x.name === q.colour) ?? (design?.shown ? closest(c.colours, design.shown) : null) ?? c.colours[0];
  let problem: string = PROBLEMS.notSliced;
  for (const c of nearest) {
    const slice = await sliceFor(db, q, a, c, { from });
    const printer = { printerId: c.printerId, printerPinned: !!chosen, colour: colourFrom(c)?.name ?? null };
    if (slice && (slice.status === "queued" || slice.status === "running")) return { status: "slicing", ...printer, problem: null };
    if (!slice || slice.status === "failed") continue;
    const offer = await offerFrom({ candidate: c, slice, size, quantity: q.quantity, method: q.delivery, shippingId: q.shippingRateId, dest, rates: rates.get(c.makerId) ?? [] });
    if (!offer) {
      problem = PROBLEMS.noShipping;
      continue;
    }
    return { status: "priced", basis: "sliced", ...printer, sliceId: slice.id, price: offer.price, timing: offer.timing, shippingRateId: offer.shipping.id, problem: null };
  }
  return { status: "needs_manual", problem, printerId: null, printerPinned: false };
}

/** Where a waiting quote stands at the slicer. A file is read first, and sliced after that. */
export const lineOf = (q: Quote) => lineFor(q.status === "analysing" ? sql`${`analyse:${q.modelFileId}`}`
  : sql`select 'slice:' || s.id from slices s join model_analyses a on a.mesh_file_id = s.mesh_file_id where a.file_id = ${q.modelFileId} and s.status = 'queued'`);

/** After a slice or an analysis finishes, every quote waiting on it moves on. Two people with the same file share one slicer run, so that is matched by contents. */
export async function refreshWaitingQuotes(where: { fileId: string } | { meshSha256: string }, from?: string): Promise<void> {
  const rows = "fileId" in where
    ? await db.select({ id: Q.id }).from(Q).where(and(eq(Q.modelFileId, where.fileId), inArray(Q.status, ["analysing", "slicing"])))
    : await db.select({ id: Q.id }).from(Q).innerJoin(schema.modelAnalyses, eq(schema.modelAnalyses.fileId, Q.modelFileId)).innerJoin(schema.files, eq(schema.files.id, schema.modelAnalyses.meshFileId))
        .where(and(eq(schema.files.sha256, where.meshSha256), eq(Q.status, "slicing"))).orderBy(desc(Q.updatedAt)).limit(200);
  for (const r of rows) await refreshQuote(r.id, from);
}
