import { and, desc, eq, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { POLICY } from "../../config";
import { db, schema } from "../db";
import type { PriceBreakdown, Timing } from "../db/schema";
import { openToAll, whileListed } from "../files/listed";
import type { Viewer } from "../files/service";
import { findPrinters, materialAvailability, type Candidate } from "../matching/query";
import { hasNoUnits, UNITS, type Unit } from "../mesh/resize";
import { ableNow, couldPrice, destOf, getQuote, heldUntil, offerFrom, PROBLEMS, ratesFor, sizeOf, slicesFor, type Quote } from "./service";

export type PrinterCard = {
  printerId: string; model: string; nickname: string; usable: [number, number, number];
  makerName: string; makerSlug: string; /** Shown, and never part of who is chosen. */ into: string[]; mat: string; suburb: string; state: string; distanceKm: number | null; ratingSum: number; ratingCount: number; isDemo: boolean;
  offersShipping: boolean; offersCollection: boolean; queueHours: number; limitations: string;
  /** Null while the slicer is still working out this printer's price. */
  offer: { itemsCents: number; shippingCents: number; totalCents: number; shippingLabel: string; dispatchBy: string; arriveFrom: string | null; arriveTo: string | null; printSeconds: number } | null;
};
export type DeliveryChoice = { id: string; method: "ship" | "collect"; label: string; priceCents: number; transit: { min: number; max: number } | null; source: string };
/** The customer's side of a price. What the maker earns and what we keep stay on the server. */
export type CustomerPrice = Omit<PriceBreakdown, "platformFeeCents" | "earningsCents">;
export const forCustomer = ({ platformFeeCents: _f, earningsCents: _e, ...price }: PriceBreakdown): CustomerPrice => price;

export type QuoteView = {
  id: string; status: Quote["status"]; basis: Quote["basis"]; title: string; problem: string | null; /** Why nobody can order it at this price any more: its design was taken down, or the price ran out. */ over: "gone" | "expired" | null; expiresAt: string; inBag: boolean; orderCode: string | null;
  quantity: number; materialId: string; colour: string | null; quality: Quote["quality"]; strength: Quote["strength"]; supports: boolean; delivery: Quote["delivery"]; shippingId: string | null; pinned: boolean;
  destination: { suburb: string; state: string; postcode: string } | null;
  price: CustomerPrice | null; timing: Timing | null;
  part: { size: [number, number, number]; volumeCm3: number; /** Null when they may not open the file, as with a design whose creator does not share it. */ meshId: string | null; issues: { code: string; severity: string; message: string }[]; pieces: number; /** How we read a file that does not state its unit. Null when it does, or when the size is already settled. */ unit: Unit | null } | null;
  origin: { kind: "upload" } | { kind: "design"; /** Null once the listing is gone. */ slug: string | null; imagePath: string | null; imageFileId: string | null; shownColour: string | null; creator: string; licence: string } | { kind: "project"; code: string };
  printer: PrinterCard | null; others: PrinterCard[]; deliveries: DeliveryChoice[];
  materials: { id: string; name: string; goodFor: string; watchOut: string; makers: number; /** One of them can take it now. Only looked up when there is no price. */ free: boolean; why: string | null }[];
  colours: { name: string; hex: string }[];
  slicer: { version: string; machine: string; process: string; filament: string; layers: number } | null;
  /** Prices makers worked out themselves, for parts the slicer could not price. Only those that can still be had. */
  hand: { id: string; maker: string; slug: string; into: string[]; mat: string; isDemo: boolean; suburb: string; state: string; itemsCents: number; shippingCents: number; productionDays: number; note: string; until: string; chosen: boolean }[];
  /** Before anybody is asked for a price by hand: how many would be. None when nobody here can do it, and then the page promises nobody. */
  couldAsk: number;
  /** While makers are being asked: how many have it in front of them now, and how many have been asked in all. */
  asking: { looking: number; asked: number } | null;
  /** The maker whose price they picked, once that maker cannot do it any more. */
  lost: string | null;
  /** What they told makers when asking for a price, and where to write about it if they want that. */
  askedWith: { email: string | null; note: string };
  /** When nobody can post this part, or nobody nearby offers collection, whether the other way would work. */
  otherWay: { method: "ship" | "collect"; suburb: string; state: string; distanceKm: number | null } | null;
};

const card = (c: Candidate, offer: PrinterCard["offer"]): PrinterCard => ({
  printerId: c.printerId, model: c.modelName, nickname: c.printerName, usable: c.usable, makerName: c.makerName, makerSlug: c.makerSlug, into: c.into, mat: c.mat, suburb: c.suburb, state: c.state, distanceKm: c.distanceKm,
  ratingSum: c.ratingSum, ratingCount: c.ratingCount, isDemo: c.isDemo, offersShipping: c.offersShipping, offersCollection: c.offersCollection, queueHours: Math.round(c.queueHours * 10) / 10, limitations: c.limitations, offer,
});

/**
 * Everything the quote page shows. Other printers are priced with their own slicer run, not by scaling this
 * one, so comparing them is fair. Runs that do not exist yet are queued and appear on a later refresh.
 */
export async function quoteView(viewer: Viewer, id: string, others = 5): Promise<QuoteView> {
  const q = await getQuote(viewer, id);
  const [[a], [file], design, project, materials, slicer, hand, order] = await Promise.all([
    db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.modelFileId)),
    db.select({ scale: schema.files.scale, source: sql<string | null>`(select o.filename from files o where o.id = ${schema.files.resizedFrom})` }).from(schema.files).where(eq(schema.files.id, q.modelFileId)),
    q.designId ? db.select({ slug: whileListed(schema.designs.slug), imagePath: schema.designs.imagePath, imageFileId: whileListed(schema.designs.imageFileId), shownColour: schema.designs.shownColour, creator: schema.designs.creatorName, licence: schema.licences.name }).from(schema.designs).innerJoin(schema.licences, eq(schema.licences.id, schema.designs.licenceId)).where(eq(schema.designs.id, q.designId)) : [],
    q.projectId ? db.select({ code: schema.designRequests.code }).from(schema.projects).innerJoin(schema.designRequests, eq(schema.designRequests.id, schema.projects.requestId)).where(eq(schema.projects.id, q.projectId)) : [],
    db.select().from(schema.materials).orderBy(schema.materials.position),
    q.sliceId ? slicerFacts(q.sliceId) : null,
    db.select({ id: schema.manualQuotes.id, itemsCents: schema.manualQuotes.itemsCents, shippingCents: schema.manualQuotes.shippingCents, productionDays: schema.manualQuotes.productionDays, note: schema.manualQuotes.note, answeredAt: schema.manualQuotes.answeredAt, declinedAt: schema.manualQuotes.declinedAt, makerId: schema.makers.id, maker: schema.makers.displayName, slug: schema.makers.slug, into: schema.makers.into, mat: schema.makers.mat, isDemo: schema.makers.isDemo, printerId: schema.manualQuotes.printerId, suburb: schema.makers.suburb, state: schema.makers.state })
      .from(schema.manualQuotes).innerJoin(schema.printers, eq(schema.printers.id, schema.manualQuotes.printerId)).innerJoin(schema.makers, eq(schema.makers.id, schema.printers.makerId)).where(eq(schema.manualQuotes.quoteId, q.id)),
    q.status === "ordered" ? db.select({ code: schema.orders.code }).from(schema.orders).where(eq(schema.orders.quoteId, q.id)).orderBy(desc(schema.orders.createdAt)).limit(1) : [],
  ]);
  const ready = a?.status === "ready", size = ready ? sizeOf(a) : null, dest = destOf(q);
  const need = size && { size, materialId: q.materialId, autoOrient: q.autoOrient };
  const gone = design[0]?.slug === null, open = need && !gone && !["ordered", "expired"].includes(q.status);
  // Once people are pricing it, the slicer has already said it cannot, so there are no other printers to compare.
  const manual = q.basis === "manual", asking = q.status === "needs_manual" || q.status === "manual_requested";
  const able = open && hand.length ? await ableNow(q, hand.map((h) => h.printerId)) : [], current = hand.filter((h) => !h.declinedAt && able.some((c) => c.printerId === h.printerId));
  const prices = current.filter((h) => h.answeredAt && heldUntil(h.answeredAt) > new Date());
  const wrongWay = open && asking && q.problem !== null && [PROBLEMS.noShipping, PROBLEMS.noCollection].some((p) => p === q.problem);

  let mine: PrinterCard | null = null, rest: PrinterCard[] = [], colours: QuoteView["colours"] = [], deliveries: DeliveryChoice[] = [], stock: Awaited<ReturnType<typeof materialAvailability>> = new Map();
  if (open) {
    const base = { need, from: dest, excludeUserId: q.userId, quoteIds: [q.id] };
    const [near, same, made] = await Promise.all([
      manual || asking ? [] : findPrinters({ ...base, method: q.delivery, limit: others + 1 }),
      manual ? able.filter((c) => c.printerId === q.printerId) : q.printerId && !asking ? findPrinters({ ...base, printerId: q.printerId, ignoreCapacity: true, limit: 1 }) : [],
      materialAvailability({ size, autoOrient: q.autoOrient }, q.delivery, q.userId, asking),
    ]);
    stock = made;
    const list = [...same, ...near.filter((c) => c.printerId !== q.printerId)].slice(0, others + 1);
    const [rates, slices] = await Promise.all([ratesFor(list.map((c) => c.makerId)), manual ? [] : slicesFor(list.map((c) => ({ q, a, c, compare: c.printerId !== q.printerId })), viewer.from)]);
    const priced = await Promise.all(list.map(async (c, n) => {
      const slice = slices[n];
      if (slice?.status === "failed") return null;
      const o = slice?.status === "done" ? await offerFrom({ candidate: c, slice, size, quantity: q.quantity, method: q.delivery, shippingId: c.printerId === q.printerId ? q.shippingRateId : null, dest, rates: rates.get(c.makerId) ?? [] }) : null;
      if (slice?.status === "done" && !o) return null;
      return { c, o, card: card(c, o && { itemsCents: o.price.itemsCents, shippingCents: o.price.shippingCents, totalCents: o.price.totalCents, shippingLabel: o.price.shippingLabel, dispatchBy: o.timing.dispatchBy, arriveFrom: o.timing.arriveFrom, arriveTo: o.timing.arriveTo, printSeconds: o.price.printSeconds }) };
    }));
    const me = priced.find((p) => p?.c.printerId === q.printerId);
    mine = me?.card ?? null;
    colours = me?.c.colours ?? [];
    deliveries = me?.o?.options.map(({ id: k, method, label, priceCents, transit, source }) => ({ id: k, method, label, priceCents, transit, source })) ?? [];
    rest = priced.filter((p) => !!p && p.c.printerId !== q.printerId).map((p) => p!.card);
  }
  const other = q.delivery === "ship" ? "collect" : "ship";
  // Also when the file itself could not be read, because a person may still manage.
  const could = !gone && q.status === "needs_manual" ? await couldPrice(q, hand.filter((h) => h.declinedAt).map((h) => h.makerId)) : [];
  const [alt] = wrongWay ? await findPrinters({ need: need!, from: dest, excludeUserId: q.userId, quoteIds: [q.id], method: other, limit: 1 }) : [];
  return {
    id: q.id, status: q.status, basis: q.basis, title: q.title, problem: q.problem, over: gone ? "gone" : q.expiresAt < new Date() ? "expired" : null, expiresAt: q.expiresAt.toISOString(), inBag: !!q.baggedAt, orderCode: order[0]?.code ?? null,
    quantity: q.quantity, materialId: q.materialId, colour: q.colour, quality: q.quality, strength: q.strength, supports: q.supports, delivery: q.delivery, shippingId: q.shippingRateId, pinned: q.printerPinned,
    destination: dest && { suburb: dest.suburb, state: dest.state, postcode: dest.postcode },
    price: q.price && forCustomer(q.price), timing: q.timing,
    part: ready ? { size: size!, volumeCm3: (a.volumeMm3 ?? 0) / 1000, meshId: q.designId && !(a.meshFileId && (await openToAll(a.meshFileId))) ? null : a.meshFileId, issues: a.issues.map(({ code, severity, message }) => ({ code, severity, message })), pieces: a.shells ?? 1, unit: q.designId || q.projectId || !hasNoUnits(a.format) || /\.(3mf|step|stp)$/i.test(file.source ?? "") ? null : ((Object.keys(UNITS) as Unit[]).find((u) => Math.abs(UNITS[u] - (file.scale ?? 1)) < 1e-6) ?? null) } : null,
    origin: design[0] ? { kind: "design", ...design[0] } : project[0] ? { kind: "project", code: project[0].code } : { kind: "upload" },
    printer: mine, others: rest, deliveries, colours,
    materials: materials.map((m) => ({ id: m.id, name: m.name, goodFor: m.goodFor, watchOut: m.watchOut, makers: stock.get(m.id)?.count ?? 0, free: stock.get(m.id)?.free ?? false, why: stock.get(m.id)?.why ?? "Nobody taking orders has this in stock." })),
    slicer, couldAsk: Math.min(POLICY.asksAtOnce, could.length), asking: q.status === "manual_requested" ? { looking: current.filter((h) => !h.answeredAt).length, asked: hand.length } : null,
    hand: prices.map((h) => ({ id: h.id, maker: h.maker, slug: h.slug, into: h.into, mat: h.mat, isDemo: h.isDemo, chosen: manual && h.printerId === q.printerId, suburb: h.suburb, state: h.state, itemsCents: h.itemsCents!, shippingCents: h.shippingCents!, productionDays: h.productionDays!, note: h.note, until: heldUntil(h.answeredAt!).toISOString() })).sort((x, y) => x.itemsCents + x.shippingCents - y.itemsCents - y.shippingCents),
    lost: manual && open && !mine ? (hand.find((h) => h.printerId === q.printerId)?.maker ?? "This maker") : null,
    askedWith: { email: q.askEmail, note: q.askNote },
    otherWay: alt ? { method: other, suburb: alt.suburb, state: alt.state, distanceKm: alt.distanceKm } : null,
  };
}

async function slicerFacts(sliceId: string): Promise<QuoteView["slicer"]> {
  const S = schema.slices, P = schema.slicerProfiles;
  const [s] = await db.select().from(S).where(eq(S.id, sliceId));
  if (!s?.slicerVersion) return null;
  const names = await db.select({ id: P.id, name: P.name }).from(P).where(or(eq(P.id, s.machineProfileId), eq(P.id, s.processProfileId), eq(P.id, s.filamentProfileId)));
  const name = (id: string) => names.find((n) => n.id === id)?.name ?? "";
  return { version: s.slicerVersion, machine: name(s.machineProfileId), process: name(s.processProfileId), filament: name(s.filamentProfileId), layers: s.layers ?? 0 };
}

/** The last contact details and address this person gave, so ordering again needs no typing. They count even if they backed out of paying, since that is when they try again. */
export async function lastDelivery(viewer: Viewer) {
  const O = schema.orders;
  const who = or(viewer.userId ? eq(O.userId, viewer.userId) : undefined, viewer.visitorId ? and(eq(O.visitorId, viewer.visitorId), isNull(O.userId)) : undefined);
  if (!viewer.userId && !viewer.visitorId) return null;
  const look = (more?: SQL) => db.select({ shipTo: O.shipTo, email: O.email, name: O.customerName }).from(O).where(and(who, more)).orderBy(desc(O.createdAt)).limit(1);
  const [[posted], [any]] = await Promise.all([look(isNotNull(O.shipTo)), look()]);
  // Somebody who has only hired a designer gave a first name, which is not enough on a parcel.
  return any ? { shipTo: posted?.shipTo ?? null, email: any.email, name: posted?.name ?? null } : null;
}
