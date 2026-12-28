import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { codeOf } from "../../lib/typed";
import { SENT_BACK, SETUP_PAGE, SUSPENDED, WORK_PAGE } from "../../ui/words";
import { db, schema } from "../db";
import { Refused } from "../errors";
import { LOOK, withLook } from "../look";
import { onOffer, whileListed } from "../files/listed";
import { providerShare, refundedOn, split } from "../payments/split";
import { saidAbout } from "../quotes/manual";
import { heldUntil } from "../quotes/service";
import { makerForUser, needsFiles, openProblem } from "./core";
import { historyFor } from "./history";
import { add, jobOf } from "./parcel";
import { AT_WORK } from "./state";

const { assignments: A, orders: O, quotes: Q, threads: T, transfers: X } = schema;
export type MakerRow = typeof schema.makers.$inferSelect;

/** First name only, until the maker has said yes and needs an address to write on a parcel. */
export const firstName = (full: string) => full.trim().split(/\s+/)[0];

/** Until a maker accepts, what they were promised is on the offer, not yet on the order. */
const shareOf = (status: string, totalCents: number, agreed: number, back: number) => split({ status, totalCents, platformFeeCents: totalCents - agreed }, back);

/** Every job this maker holds or has been asked to take, with just enough to decide what to do next. Finished ones come last, so they are what a long list leaves out. */
export async function makerJobs(maker: MakerRow) {
  const rows = await db.select({
    offer: A.status, respondBy: A.respondBy, agreed: A.earningsCents, totalCents: O.totalCents, back: refundedOn, distanceKm: A.distanceKm, askedAt: A.createdAt,
    id: O.id, code: O.code, status: O.status, parcelId: O.parcelId, title: O.title, name: O.customerName, delivery: O.delivery, shipTo: O.shipTo, dispatchBy: O.dispatchBy, arriveTo: O.arriveTo, completedAt: O.completedAt, updatedAt: O.updatedAt,
    quantity: Q.quantity, colour: Q.colour, material: schema.materials.name, printer: schema.printers.nickname, printSeconds: schema.slices.printSeconds, ...LOOK,
    unread: sql<boolean>`coalesce(${T.lastMessageAt} > coalesce(${T.providerReadAt}, 'epoch'), false)`, paid: X.status,
  }).from(A).innerJoin(O, eq(O.id, A.orderId)).innerJoin(Q, eq(Q.id, O.quoteId)).innerJoin(schema.materials, eq(schema.materials.id, Q.materialId)).innerJoin(schema.printers, eq(schema.printers.id, A.printerId))
    .leftJoin(schema.slices, eq(schema.slices.id, A.sliceId)).leftJoin(schema.designs, eq(schema.designs.id, Q.designId)).leftJoin(schema.modelAnalyses, eq(schema.modelAnalyses.fileId, Q.modelFileId)).leftJoin(T, and(eq(T.orderId, O.id), eq(T.makerId, A.makerId))).leftJoin(X, eq(X.orderId, O.id))
    .where(and(eq(A.makerId, maker.id), or(eq(A.status, "offered"), and(inArray(A.status, ["accepted", "fulfilled"]), eq(O.makerId, maker.id))))).orderBy(sql`${O.status} in ('completed', 'refunded', 'cancelled')`, desc(O.updatedAt)).limit(300);
  const jobs = rows.map(withLook).map(({ name, shipTo, agreed, totalCents, back, ...r }) => ({ ...r, earningsCents: shareOf(r.status, totalCents, agreed, back).providerCents, customer: firstName(name), going: r.delivery === "ship" && shipTo ? `${shipTo.suburb}, ${shipTo.state}` : null }));
  const soonest = (a: (typeof jobs)[number], b: (typeof jobs)[number]) => (a.dispatchBy ?? "9").localeCompare(b.dispatchBy ?? "9");
  const held = jobs.filter((j) => j.offer !== "offered");
  // Prints that go in one parcel are one question with one answer. The first print carries the postage, so it leads.
  const asked = Map.groupBy(jobs.filter((j) => j.offer === "offered" && j.status === "finding_maker" && j.respondBy > new Date()).sort((a, b) => +a.respondBy - +b.respondBy || a.id.localeCompare(b.id)), (j) => j.parcelId ?? j.id);
  return {
    offers: [...asked.values()],
    toMake: held.filter((j) => ["accepted", "printing"].includes(j.status)).sort(soonest),
    out: held.filter((j) => ["ready", "dispatched", "delivered"].includes(j.status)).sort(soonest),
    done: held.filter((j) => ["completed", "refunded", "cancelled"].includes(j.status)).slice(0, 25),
  };
}
export type MakerJob = Awaited<ReturnType<typeof makerJobs>>["offers"][number][number];

/** How many things on each tab are waiting for this maker. */
export async function makerWaiting(maker: MakerRow) {
  const { rows: [n] } = await db.execute<{ offers: number; quotes: number }>(sql`select
    (select count(distinct coalesce(o.parcel_id, o.id))::int from assignments a join orders o on o.id = a.order_id where a.maker_id = ${maker.id} and a.status = 'offered' and a.respond_by > now() and o.status = 'finding_maker') as offers,
    (select count(*)::int from manual_quotes mq join printers p on p.id = mq.printer_id join quotes q on q.id = mq.quote_id where p.maker_id = ${maker.id} and mq.answered_at is null and mq.declined_at is null and q.status = 'manual_requested' and q.expires_at > now() and ${maker.status === "active"} and ${onOffer(sql`q.design_id`)}) as quotes`);
  return n;
}

/** One job. Street addresses appear after accepting. They disappear again once the order is finished, and so do the customer's files. */
export async function makerJob(userId: string, code: string) {
  const maker = await makerForUser(db, userId);
  const [row] = maker ? await db.select({ a: A, o: O, q: Q, material: schema.materials.name, printer: schema.printers, model: schema.printerModels }).from(A).innerJoin(O, eq(O.id, A.orderId)).innerJoin(Q, eq(Q.id, O.quoteId)).innerJoin(schema.materials, eq(schema.materials.id, Q.materialId))
    .innerJoin(schema.printers, eq(schema.printers.id, A.printerId)).innerJoin(schema.printerModels, eq(schema.printerModels.id, schema.printers.modelId)).where(and(eq(O.code, codeOf(code)), eq(A.makerId, maker.id))).orderBy(desc(A.attempt)).limit(1) : [];
  if (!maker || !row) throw new Refused("We could not find that job.", 404);
  const { a, o, q, material, printer, model } = row;
  const mine = o.makerId === maker.id && ["accepted", "fulfilled"].includes(a.status), offered = a.status === "offered" && o.status === "finding_maker";
  if (!mine && !offered) return { gone: true as const, code: o.code, title: o.title, how: a.status, handPriced: q.basis === "manual" };
  const S = schema.slices, P = schema.slicerProfiles;
  const [[slice], [file], [an], [design], events, [thread], [transfer], [review], problem, [{ back }], parcel, job] = await Promise.all([
    a.sliceId ? db.select().from(S).where(eq(S.id, a.sliceId)) : [],
    db.select({ id: schema.files.id, filename: schema.files.filename, bytes: schema.files.bytes }).from(schema.files).where(eq(schema.files.id, q.modelFileId)),
    db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.modelFileId)),
    q.designId ? db.select({ slug: whileListed(schema.designs.slug), creator: schema.designs.creatorName, licence: schema.licences.name }).from(schema.designs).innerJoin(schema.licences, eq(schema.licences.id, schema.designs.licenceId)).where(eq(schema.designs.id, q.designId)) : [],
    db.select().from(schema.orderEvents).where(and(eq(schema.orderEvents.orderId, o.id), eq(schema.orderEvents.customerVisible, true))).orderBy(desc(schema.orderEvents.createdAt)),
    db.select({ id: T.id, last: T.lastMessageAt }).from(T).where(and(eq(T.orderId, o.id), eq(T.makerId, maker.id))),
    mine ? db.select().from(X).where(eq(X.orderId, o.id)) : [],
    mine ? db.select().from(schema.reviews).where(eq(schema.reviews.orderId, o.id)) : [],
    mine ? openProblem(db, o.id) : null,
    db.select({ back: refundedOn }).from(O).where(eq(O.id, o.id)),
    // The rest of the parcel, as far as it is or was this maker's.
    o.parcelId ? db.select({ code: O.code, title: O.title, status: O.status, earningsCents: A.earningsCents }).from(O).innerJoin(A, and(eq(A.orderId, O.id), eq(A.makerId, maker.id), inArray(A.status, ["offered", "accepted", "fulfilled"]))).where(and(eq(O.parcelId, o.parcelId), ne(O.id, o.id))).orderBy(O.id) : [],
    jobOf(db, o),
  ]);
  const share = shareOf(o.status, o.totalCents, a.earningsCents, back), open = offered || needsFiles(o.status, problem);
  const profiles = slice ? await db.select({ id: P.id, name: P.name }).from(P).where(inArray(P.id, [slice.machineProfileId, slice.processProfileId, slice.filamentProfileId])) : [];
  const named = (id?: string) => profiles.find((p) => p.id === id)?.name ?? "";
  const [stock] = await db.select().from(schema.printerMaterials).where(and(eq(schema.printerMaterials.printerId, printer.id), eq(schema.printerMaterials.materialId, q.materialId)));
  return {
    gone: false as const, offered, maker,
    order: { id: o.id, code: o.code, title: o.title, status: o.status, delivery: o.delivery, dispatchBy: o.dispatchBy, arriveTo: o.arriveTo, carrier: o.carrier, trackingNumber: o.trackingNumber, trackingUrl: o.trackingUrl, placedAt: o.placedAt, completedAt: o.completedAt, totalCents: o.totalCents, postageCents: o.price.shippingCents, postageLabel: o.price.shippingLabel },
    parcel, /** How many prints the next step covers. */ prints: job.length, /** For everything in the parcel, while they are deciding. */ altogetherCents: a.earningsCents + add(parcel, (x) => x.earningsCents),
    customer: firstName(o.customerName), going: o.shipTo ? `${o.shipTo.suburb}, ${o.shipTo.state}` : null, shipTo: mine && AT_WORK.includes(o.status) ? o.shipTo : null,
    respondBy: a.respondBy, distanceKm: a.distanceKm, earningsCents: share.providerCents, commissionCents: share.commissionCents, backCents: o.totalCents - share.leftCents,
    part: { quantity: q.quantity, material, colour: q.colour, hex: stock?.colours.find((c) => c.name === q.colour)?.hex ?? null, quality: q.quality, strength: q.strength, supports: q.supports, autoOrient: q.autoOrient, handPriced: q.basis === "manual", said: await saidAbout(q), meshId: open ? (an?.meshFileId ?? null) : null, size: an?.sizeX ? ([an.sizeX, an.sizeY!, an.sizeZ!] as [number, number, number]) : null, issues: an?.issues ?? [] },
    printer: { name: printer.nickname, model: `${model.manufacturer} ${model.model}` }, /** Null once they can no longer open it. */ file: open ? file : null, design: q.designId ? design : null,
    slice: slice?.status === "done" ? { printSeconds: slice.printSeconds!, grams: slice.filamentGrams!, layers: slice.layers, version: slice.slicerVersion, warnings: slice.warnings, projectFileId: open ? slice.projectFileId : null, machine: named(slice.machineProfileId), process: named(slice.processProfileId), filament: named(slice.filamentProfileId), settings: slice.settings } : null,
    // Only what has happened since it reached this maker, starting with the line saved in the same moment. Who was asked before them is not their business.
    events: historyFor(events.filter((e) => e.createdAt >= a.createdAt && !(e.actor === "system" && e.toStatus === "finding_maker")), firstName(o.customerName)), threadId: thread?.id ?? null, talked: !!thread?.last,
    transfer: transfer ? { status: transfer.status, amountCents: transfer.amountCents, sentCents: transfer.sentCents, reason: transfer.blockedReason, paidAt: transfer.paidAt } : null,
    review: review?.status === "published" ? { rating: review.rating, body: review.body } : null, problem,
  };
}
export type MakerJobView = Extract<Awaited<ReturnType<typeof makerJob>>, { gone: false }>;

/** Parts the slicer could not price, waiting for this maker's own figure. */
export async function handQuotes(maker: MakerRow) {
  const MQ = schema.manualQuotes, An = schema.modelAnalyses;
  const rows = await db.select({
    id: MQ.id, said: Q.askNote, until: Q.expiresAt, answeredAt: MQ.answeredAt, declinedAt: MQ.declinedAt, itemsCents: MQ.itemsCents, shippingCents: MQ.shippingCents, productionDays: MQ.productionDays, at: MQ.createdAt, printer: schema.printers.nickname,
    title: Q.title, status: Q.status, quantity: Q.quantity, colour: Q.colour, quality: Q.quality, strength: Q.strength, problem: Q.problem, delivery: Q.delivery, suburb: Q.destSuburb, state: Q.destState, chosen: sql<boolean>`${Q.printerId} = ${MQ.printerId}`, listed: onOffer(Q.designId),
    material: schema.materials.name, fileId: schema.files.id, filename: schema.files.filename, meshId: An.meshFileId, x: An.sizeX, y: An.sizeY, z: An.sizeZ,
  }).from(MQ).innerJoin(Q, eq(Q.id, MQ.quoteId)).innerJoin(schema.printers, eq(schema.printers.id, MQ.printerId)).innerJoin(schema.materials, eq(schema.materials.id, Q.materialId)).innerJoin(schema.files, eq(schema.files.id, Q.modelFileId)).leftJoin(An, eq(An.fileId, Q.modelFileId))
    .where(eq(schema.printers.makerId, maker.id)).orderBy(sql`(${MQ.answeredAt} is null and ${MQ.declinedAt} is null and ${Q.status} = 'manual_requested' and ${Q.expiresAt} > now()) desc`, desc(MQ.createdAt)).limit(60);
  const all = rows.map((r) => ({ ...r, size: r.x ? ([r.x, r.y!, r.z!] as [number, number, number]) : null }));
  return { open: all.filter((r) => maker.status === "active" && !r.answeredAt && !r.declinedAt && r.status === "manual_requested" && r.until > new Date() && r.listed), past: all.filter((r) => r.answeredAt || r.declinedAt).map((r) => ({ ...r, ranOut: !!r.answeredAt && Math.min(+r.until, +heldUntil(r.answeredAt)) <= Date.now() })) };
}

/** What someone has earned, what is stuck and why, and what has reached their bank. */
export async function earnings(userId: string, kind: "print" | "design") {
  const PA = schema.payoutAccounts, theirs = and(eq(X.payeeUserId, userId), eq(O.kind, kind));
  const [[account], [person], rows, [total], held] = await Promise.all([
    db.select().from(PA).where(eq(PA.userId, userId)),
    db.select({ email: schema.users.email, confirmed: schema.users.emailVerified }).from(schema.users).where(eq(schema.users.id, userId)),
    db.select({ id: X.id, code: O.code, title: O.title, status: X.status, amountCents: X.amountCents, sentCents: X.sentCents, commissionCents: X.commissionCents, reason: X.blockedReason, paidAt: X.paidAt, at: X.createdAt, provider: X.provider }).from(X).innerJoin(O, eq(O.id, X.orderId)).where(theirs).orderBy(desc(X.createdAt)).limit(200),
    // Every job counts here, not only the ones listed.
    db.select({ paidCents: sql<number>`coalesce(sum(${X.sentCents}), 0)::int`, stuckCents: sql<number>`coalesce(sum(${X.amountCents}) filter (where ${X.status} in ('pending', 'blocked', 'failed')), 0)::int` }).from(X).innerJoin(O, eq(O.id, X.orderId)).where(theirs),
    // Work the customer has paid for and that is not finished yet.
    kind === "print"
      ? db.select({ cents: sql<number>`coalesce(sum(${providerShare}), 0)::int`, n: sql<number>`count(*)::int` }).from(O).innerJoin(schema.makers, eq(schema.makers.id, O.makerId)).where(and(eq(schema.makers.userId, userId), inArray(O.status, ["accepted", "printing", "ready", "dispatched", "delivered"])))
      : db.select({ cents: sql<number>`coalesce(sum(${providerShare}), 0)::int`, n: sql<number>`count(*)::int` }).from(O).innerJoin(schema.designers, eq(schema.designers.id, O.designerId)).where(and(eq(schema.designers.userId, userId), inArray(O.status, ["in_progress", "delivered"]))),
  ]);
  const bank = account ? await db.select().from(schema.payouts).where(eq(schema.payouts.payoutAccountId, account.id)).orderBy(desc(schema.payouts.createdAt)).limit(24) : [];
  return { account: account ?? null, /** The address they still have to confirm before we take their bank details. */ toConfirm: person?.confirmed ? null : (person?.email ?? null), rows, bank, working: held[0], ...total };
}

/** What is left to do before a new maker can go live. */
export async function setupOf(maker: MakerRow | undefined, userId: string) {
  if (!maker) return { profile: false, printers: 0, rates: 0, needsRates: true, payouts: false };
  const [[p], [r], [acct]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(schema.printers).where(and(eq(schema.printers.makerId, maker.id), sql`${schema.printers.status} <> 'retired'`)),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.makerShippingRates).where(and(eq(schema.makerShippingRates.makerId, maker.id), eq(schema.makerShippingRates.active, true))),
    db.select().from(schema.payoutAccounts).where(eq(schema.payoutAccounts.userId, userId)),
  ]);
  return { profile: true, printers: p.n, rates: r.n, needsRates: maker.offersShipping, payouts: !!acct?.transfersActive };
}

/** What staff wrote to someone under a title, the latest first. */
export async function staffNote(userId: string, title: string, href: string): Promise<string | null> {
  const N = schema.notifications;
  const [n] = await db.select().from(N).where(and(eq(N.userId, userId), eq(N.title, title), eq(N.href, href))).orderBy(desc(N.createdAt)).limit(1);
  return n?.body || null;
}
/** What to change, if their profile came back. */
export const askedToChange = (userId: string, kind: keyof typeof SETUP_PAGE) => staffNote(userId, SENT_BACK, SETUP_PAGE[kind]);
export const whySuspended = (userId: string, kind: keyof typeof SUSPENDED) => staffNote(userId, SUSPENDED[kind], WORK_PAGE[kind]);

export const ratesOf = (makerId: string) => db.select().from(schema.makerShippingRates).where(and(eq(schema.makerShippingRates.makerId, makerId), eq(schema.makerShippingRates.active, true))).orderBy(asc(schema.makerShippingRates.priceCents));

/** Which materials each printer model can take, for the printer form. */
export async function modelChoices() {
  const [models, allowed, materials] = await Promise.all([
    db.select().from(schema.printerModels).orderBy(asc(schema.printerModels.manufacturer), asc(schema.printerModels.model)),
    db.select().from(schema.modelMaterials), db.select().from(schema.materials).orderBy(asc(schema.materials.position)),
  ]);
  return models.map((m) => ({
    id: m.id, name: `${m.manufacturer} ${m.model}`, build: [m.buildX, m.buildY, m.buildZ] as [number, number, number], usable: [m.usableX, m.usableY, m.usableZ] as [number, number, number], enclosure: m.enclosure, filtration: m.filtration, stockNozzle: m.stockNozzle, stockNozzleHardened: m.stockNozzleHardened, limitations: m.limitations, verifiedOn: m.verifiedOn,
    materials: materials.flatMap((x) => {
      const s = allowed.find((r) => r.modelId === m.id && r.materialId === x.id);
      return s && s.support !== "not_supported" ? [{ id: x.id, name: x.name, requirement: s.requirement, needsEnclosure: x.needsEnclosure, needsFiltration: x.needsFiltration, needsHardened: x.needsHardenedNozzle, watchOut: x.watchOut }] : [];
    }),
  }));
}
export type ModelChoice = Awaited<ReturnType<typeof modelChoices>>[number];

