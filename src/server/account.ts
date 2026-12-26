import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { POLICY } from "../config";
import { fromPrices } from "./catalogue/prices";
import { listingsById } from "./catalogue/service";
import { db, schema } from "./db";
import { onOffer } from "./files/listed";
import type { Viewer } from "./files/service";
import { LOOK, withLook } from "./look";
import { movedOn } from "./messages/service";
import { detailsOf } from "./people/designers";
import { inPlaySql } from "./requests/asked";
import { theirBriefs, theirOrders, theirPrices, theirSaved } from "./whose";

const { orders: O, makers: M, designers: De, designs: D, quotes: Q, modelAnalyses: A, designRequests: R, projects: P, requestInvites: Inv, notifications: N, threads: T } = schema;

const cover = sql<string | null>`(select f.id from design_request_files rf join files f on f.id = rf.file_id where rf.request_id = ${R.id} and f.content_type like 'image/%' and f.content_type <> 'image/heic' order by f.created_at limit 1)`;

/** Prints that are paid for and not finished yet. The ones that wait for their customer come first, so a long list never leaves those out. */
export async function printsUnderWay(v: Viewer) {
  const rows = await db.select({
    code: O.code, title: O.title, status: O.status, delivery: O.delivery, totalCents: O.totalCents, dispatchBy: O.dispatchBy, arriveFrom: O.arriveFrom, arriveTo: O.arriveTo, carrier: O.carrier, trackingNumber: O.trackingNumber, trackingUrl: O.trackingUrl,
    placedAt: O.placedAt, deliveredAt: O.deliveredAt, maker: M.displayName, byHand: sql<boolean>`coalesce(${Q.basis} = 'manual', false)`, problem: sql<boolean>`exists (select 1 from refunds r where r.order_id = ${O.id} and r.status in ('requested','approved','processing'))`, ...LOOK,
  }).from(O).leftJoin(M, eq(M.id, O.makerId)).leftJoin(Q, eq(Q.id, O.quoteId)).leftJoin(D, eq(D.id, Q.designId)).leftJoin(A, eq(A.fileId, Q.modelFileId))
    .where(and(theirOrders(v), eq(O.kind, "print"), notInArray(O.status, ["awaiting_payment", "completed", "cancelled", "refunded"]))).orderBy(sql`${O.status} in ('needs_customer', 'ready', 'delivered') desc`, sql`${O.arriveTo} asc nulls last`, desc(O.placedAt)).limit(60);
  return rows.map(withLook);
}
export type PrintUnderWay = Awaited<ReturnType<typeof printsUnderWay>>[number];

/** A quote from somebody who may no longer work here cannot be accepted, so it is not one. */
const QUOTED = sql`proposals p join designers d on d.id = p.designer_id and d.status = 'active' where p.request_id = ${R.id} and p.status in ('submitted', 'accepted')`;
/** Makers' own prices that can still be had. */
const PRICED_BY_HAND = sql`manual_quotes h join printers p on p.id = h.printer_id join makers m on m.id = p.maker_id where h.quote_id = ${Q.id} and h.answered_at > now() - make_interval(days => ${POLICY.quoteDays}) and h.declined_at is null and p.status = 'active' and m.status = 'active' and m.paused_at is null`;

/** Briefs that are still open, and design projects still being worked on. */
export async function briefsUnderWay(v: Viewer) {
  const rows = await db.select({
    code: R.code, title: R.title, status: R.status, at: R.createdAt, stage: P.stage, dueOn: P.dueOn, designer: De.displayName, cover,
    /** Everybody they sent it to, and how many of those may still come back with a price. */
    tried: sql<number>`(select count(*)::int from request_invites i where i.request_id = ${R.id})`, asked: sql<number>`(select count(*)::int from ${Inv} join ${De} on ${De.id} = ${Inv.designerId} where ${Inv.requestId} = ${R.id} and ${inPlaySql})`,
    quotes: sql<number>`(select count(*)::int from ${QUOTED})`, lowest: sql<number | null>`(select min(p.price_cents)::int from ${QUOTED})`,
  }).from(R).leftJoin(P, eq(P.requestId, R.id)).leftJoin(De, eq(De.id, P.designerId))
    .where(and(theirBriefs(v), ne(R.status, "closed"), or(isNull(P.stage), notInArray(P.stage, ["approved", "settled", "cancelled"])))).orderBy(desc(R.createdAt)).limit(40);
  return rows.map(({ cover: c, stage, ...r }) => ({ ...r, stage: stage === "awaiting_payment" ? null : stage, designer: stage === "awaiting_payment" ? null : r.designer, image: c ? `/api/files/${c}` : null }));
}
export type BriefUnderWay = Awaited<ReturnType<typeof briefsUnderWay>>[number];

const STILL_GOOD = () => and(inArray(Q.status, ["priced", "needs_manual", "manual_requested"]), gt(Q.expiresAt, new Date()), onOffer(Q.designId));

/** Prices someone asked for and has not ordered. */
export async function unusedPrices(v: Viewer) {
  const rows = await db.select({
    id: Q.id, title: Q.title, status: Q.status, price: Q.price, quantity: Q.quantity, material: schema.materials.name, colour: Q.colour, expiresAt: Q.expiresAt, baggedAt: Q.baggedAt,
    offers: sql<number>`(select count(*)::int from ${PRICED_BY_HAND})`, ...LOOK,
  }).from(Q).innerJoin(schema.materials, eq(schema.materials.id, Q.materialId)).leftJoin(D, eq(D.id, Q.designId)).leftJoin(A, eq(A.fileId, Q.modelFileId))
    .where(and(theirPrices(v), STILL_GOOD())).orderBy(desc(Q.updatedAt)).limit(12);
  return rows.map(({ price, baggedAt, ...r }) => ({ ...withLook(r), totalCents: price?.totalCents ?? null, inBag: !!baggedAt }));
}
export type UnusedPrice = Awaited<ReturnType<typeof unusedPrices>>[number];

/** Finished, cancelled and refunded orders, newest first, with what was paid and what came back. */
export async function pastOrders(v: Viewer, limit: number) {
  const rows = await db.select({
    code: O.code, kind: O.kind, title: O.title, status: O.status, totalCents: O.totalCents, placedAt: O.placedAt, requestCode: R.code, who: sql<string | null>`coalesce(${M.displayName}, ${De.displayName})`, canRepeat: sql<boolean>`${O.quoteId} is not null and ${onOffer(Q.designId)}`,
    refundedCents: sql<number>`coalesce((select sum(r.amount_cents) from refunds r where r.order_id = ${O.id} and r.status = 'succeeded'), 0)::int`, reviewed: sql<boolean>`exists (select 1 from reviews v where v.order_id = ${O.id})`, ...LOOK,
  }).from(O).leftJoin(M, eq(M.id, O.makerId)).leftJoin(De, eq(De.id, O.designerId)).leftJoin(Q, eq(Q.id, O.quoteId)).leftJoin(D, eq(D.id, Q.designId)).leftJoin(A, eq(A.fileId, Q.modelFileId)).leftJoin(P, eq(P.id, O.projectId)).leftJoin(R, eq(R.id, P.requestId))
    .where(and(theirOrders(v), isNotNull(O.placedAt), inArray(O.status, ["completed", "cancelled", "refunded"]))).orderBy(desc(O.placedAt)).limit(limit + 1);
  return { orders: rows.slice(0, limit).map(withLook), more: rows.length > limit };
}
export type PastOrder = Awaited<ReturnType<typeof pastOrders>>["orders"][number];

/** What someone kept for later. Things that have since been taken down are left out. */
export async function savedThings(v: Viewer) {
  const S = schema.savedItems;
  const rows = await db.select().from(S).where(theirSaved(v)).orderBy(desc(S.createdAt)).limit(200);
  const ids = (k: "designId" | "designerId" | "printerId") => rows.flatMap((r) => (r[k] ? [r[k]] : []));
  const [designs, designers, printers] = await Promise.all([
    listingsById(ids("designId")),
    ids("designerId").length ? db.select({ id: De.id, slug: De.slug, name: De.displayName, headline: De.headline, suburb: De.suburb, state: De.state, from: De.minimumProjectCents, availability: De.availability, pausedAt: De.pausedAt, isDemo: De.isDemo }).from(De).where(and(inArray(De.id, ids("designerId")), eq(De.status, "active"))) : [],
    ids("printerId").length ? db.select({ id: schema.printers.id, model: sql<string>`${schema.printerModels.manufacturer} || ' ' || ${schema.printerModels.model}`, paused: sql<boolean>`${schema.printers.status} <> 'active' or ${M.pausedAt} is not null`, maker: M.displayName, slug: M.slug, suburb: M.suburb, state: M.state, isDemo: M.isDemo })
      .from(schema.printers).innerJoin(M, eq(M.id, schema.printers.makerId)).innerJoin(schema.printerModels, eq(schema.printerModels.id, schema.printers.modelId)).where(and(inArray(schema.printers.id, ids("printerId")), eq(M.status, "active"), ne(schema.printers.status, "retired"))) : [],
  ]);
  const [prices, { portfolio }] = await Promise.all([fromPrices(designs.filter((d) => d.allowsPaidPrinting).map((d) => d.id)), detailsOf(designers.map((d) => d.id))]);
  const inOrder = <T extends { id: string }>(list: T[], order: string[]) => order.flatMap((id) => list.filter((x) => x.id === id));
  return {
    designs: inOrder(designs.map((d) => ({ ...d, from: prices[d.id] ?? null })), ids("designId")),
    designers: inOrder(designers.map((d) => ({ ...d, picture: portfolio.filter((w) => w.designerId === d.id && (w.imagePath || w.imageFileId)).map((w) => w.imagePath ?? `/api/files/${w.imageFileId}`)[0] ?? null })), ids("designerId")),
    printers: inOrder(printers, ids("printerId")),
  };
}

/**
 * For the top of every page, when somebody has no account: whether this browser has anything to come back to, and how much
 * of it is waiting for them. One question to the database, because every page asks it.
 */
export async function waitingHere(v: Viewer): Promise<{ any: boolean; answers: number }> {
  if (v.userId || !(v.visitorId || Object.keys(v.orderKeys ?? {}).length)) return { any: false, answers: 0 };
  const { rows: [r] } = await db.execute<{ any: boolean; answers: number }>(sql`select
    (select count(*)::int from ${O} where ${theirOrders(v)} and ${O.kind} = 'print' and ${O.status} in ('needs_customer', 'ready', 'delivered'))
      + (select count(*)::int from ${R} left join ${P} on ${P.requestId} = ${R.id} where ${theirBriefs(v)} and ${R.status} <> 'closed' and (${P.stage} = 'delivered' or (coalesce(${P.stage}, 'awaiting_payment') = 'awaiting_payment' and exists (select 1 from ${QUOTED}))))
      + (select count(*)::int from ${Q} where ${theirPrices(v)} and ${Q.status} = 'manual_requested' and ${STILL_GOOD()} and exists (select 1 from ${PRICED_BY_HAND})) as answers,
    exists (select 1 from ${O} where ${theirOrders(v)} and ${O.placedAt} is not null) or exists (select 1 from ${R} where ${theirBriefs(v)} and ${R.status} <> 'closed')
      or exists (select 1 from ${Q} where ${theirPrices(v)} and ${STILL_GOOD()}) or exists (select 1 from ${schema.savedItems} where ${theirSaved(v)}) as any`);
  return r;
}

/** Designs this person has asked us to list. */
export async function listingsBy(userId: string) {
  return db.select({
    id: D.id, slug: D.slug, title: D.title, status: D.status, imagePath: D.imagePath, imageFileId: D.imageFileId, tint: D.tint, licence: schema.licences.name, allowsPaidPrinting: schema.licences.allowsPaidPrinting, at: D.createdAt, reading: A.status, readError: A.error,
    printed: sql<number>`(select count(*)::int from orders o join quotes q on q.id = o.quote_id where q.design_id = ${D.id} and o.placed_at is not null and o.status not in ('cancelled','refunded'))`,
    /** What we said when we took it down or sent it back. */
    note: sql<string | null>`(select n.body from notifications n where n.user_id = ${userId} and n.href = '/account/designs' and n.title = ${D.title} || ' is not listed' order by n.created_at desc limit 1)`,
  }).from(D).innerJoin(schema.licences, eq(schema.licences.id, D.licenceId)).leftJoin(A, eq(A.fileId, D.modelFileId)).where(eq(D.creatorId, userId)).orderBy(desc(D.createdAt)).limit(200);
}

export const news = (userId: string, limit = 8) => db.select({ id: N.id, title: N.title, body: N.body, href: N.href, readAt: N.readAt, at: N.createdAt }).from(N).where(eq(N.userId, userId)).orderBy(desc(N.createdAt)).limit(limit);
export async function unreadNews(userId: string): Promise<number> {
  return (await db.select({ n: sql<number>`count(*)::int` }).from(N).where(and(eq(N.userId, userId), isNull(N.readAt))))[0].n;
}
/** Marks notices read: all of them, or the ones that point at a page someone has just opened. */
export async function markSeen(userId: string | null, path?: string): Promise<void> {
  if (!userId) return;
  await db.update(N).set({ readAt: new Date() }).where(and(eq(N.userId, userId), isNull(N.readAt), path ? sql`split_part(split_part(${N.href}, '#', 1), '?', 1) = ${path}` : undefined));
}

/** The other sides of the site this person also works from. */
export async function hats(userId: string): Promise<{ maker: boolean; designer: boolean; listings: number; unreadMessages: number }> {
  const [[m], [d], [l], [t]] = await Promise.all([
    db.select({ id: M.id }).from(M).where(eq(M.userId, userId)), db.select({ id: De.id }).from(De).where(eq(De.userId, userId)),
    db.select({ n: sql<number>`count(*)::int` }).from(D).where(eq(D.creatorId, userId)),
    db.select({ n: sql<number>`count(*)::int` }).from(T).leftJoin(O, eq(O.id, T.orderId)).leftJoin(R, eq(R.id, T.requestId)).leftJoin(M, eq(M.id, T.makerId)).leftJoin(De, eq(De.id, T.designerId))
      .where(sql`${T.lastMessageAt} is not null and ((coalesce(${M.userId}, ${De.userId}) = ${userId} and not (${T.makerId} is not null and ${movedOn("threads")}) and ${T.lastMessageAt} > coalesce(${T.providerReadAt}, 'epoch')) or (coalesce(${O.userId}, ${R.userId}) = ${userId} and coalesce(${M.userId}, ${De.userId}) <> ${userId} and ${T.lastMessageAt} > coalesce(${T.customerReadAt}, 'epoch')))`),
  ]);
  return { maker: !!m, designer: !!d, listings: l.n, unreadMessages: t.n };
}
