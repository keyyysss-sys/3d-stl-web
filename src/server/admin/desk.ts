import { and, asc, desc, eq, gt, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { codeOf, looksTheSame } from "../../lib/typed";
import { db, schema } from "../db";
import { HOLDS_A_KEY } from "../email/outbox";
import { env } from "../env";
import { refundsOf } from "../orders/core";
import { modelChoices } from "../orders/maker-view";
import { comesBack, jobOf } from "../orders/parcel";
import type { OrderStatus } from "../orders/state";
import { whyStuck } from "../orders/stuck";
import { canPartRefund, refundedOn, refundNeedsUs, split } from "../payments/split";
import { detailsOf } from "../people/designers";
import { printersOf } from "../people/makers";
import { ratesFor } from "../quotes/service";
import { tooOld } from "./queries";

/** What staff pages read. Every page that calls these asks for a staff session first. */
const { orders: O, makers: M, designers: De, designs: D, users: U, quotes: Q, modelAnalyses: A, assignments: As, refunds: R, disputes: Di, payments: P, transfers: T, reports: Rp, reviews: Rv, emails: E, designSources: S } = schema;
export const PAGE = 40;
const has = (q: string, ...cols: SQL.Aliased[] | unknown[]) => or(...cols.map((c) => sql`${c} ilike ${`%${q.replace(/[\\%_]/g, "\\$&")}%`}`));
const paged = <T>(rows: T[]) => ({ rows: rows.slice(0, PAGE), more: rows.length > PAGE });

/* ------------------------------------------------------------------ checks */

/** What a printer's owner says that differs from the printer as it is sold. */
function changes(p: { nozzleHardened: boolean; hasEnclosure: boolean; hasFiltration: boolean }, m: { stockNozzleHardened: boolean; stockNozzle: string; enclosure: string; filtration: string }): string[] {
  return [
    p.nozzleHardened && !m.stockNozzleHardened && `Hardened nozzle fitted. It comes with ${m.stockNozzle.toLowerCase()}.`,
    p.hasEnclosure && m.enclosure !== "enclosed" && "Cabinet added. It is sold open.",
    p.hasFiltration && m.filtration !== "carbon" && "Filter or vent added. It is sold without one.",
    !p.hasEnclosure && m.enclosure === "enclosed" && "Says it has no cabinet, though it is sold with one.",
  ].filter((x): x is string => !!x);
}

/** Who we suspended before under the same ABN, or under a name that looks the same. Closing an account and starting again does not hide that. */
async function suspendedBefore() {
  const out = <T extends typeof M | typeof De>(t: T) => eq(t.status, "suspended");
  const [makers, designers] = await Promise.all([db.select({ name: M.displayName, abn: M.abn }).from(M).where(out(M)), db.select({ name: De.displayName }).from(De).where(out(De))]);
  const all = [...makers, ...designers.map((d) => ({ ...d, abn: null }))];
  return (name: string, abn: string | null = null) => [...new Set(all.filter((x) => (abn && x.abn === abn) || looksTheSame(x.name, name)).map((x) => x.name))];
}

export async function providersToCheck() {
  const [before, makers, lone, designers, models] = await Promise.all([
    suspendedBefore(),
    db.select({ m: M, person: U.name, email: U.email, confirmed: U.emailVerified, payouts: sql<boolean>`exists (select 1 from payout_accounts a where a.user_id = ${U.id} and a.transfers_active)` }).from(M).innerJoin(U, eq(U.id, M.userId)).where(eq(M.status, "pending_review")).orderBy(asc(M.updatedAt)).limit(PAGE),
    db.selectDistinct({ id: M.id, name: M.displayName, suburb: M.suburb, state: M.state, isDemo: M.isDemo }).from(M).innerJoin(schema.printers, eq(schema.printers.makerId, M.id)).where(and(eq(M.status, "active"), eq(schema.printers.verification, "pending"), ne(schema.printers.status, "retired"))).limit(PAGE),
    db.select({ d: De, person: U.name, email: U.email, confirmed: U.emailVerified, payouts: sql<boolean>`exists (select 1 from payout_accounts a where a.user_id = ${U.id} and a.transfers_active)` }).from(De).innerJoin(U, eq(U.id, De.userId)).where(eq(De.status, "pending_review")).orderBy(asc(De.updatedAt)).limit(PAGE),
    modelChoices(),
  ]);
  const printers = (await printersOf([...makers.map((x) => x.m.id), ...lone.map((x) => x.id)], false)).map((p) => ({ ...p, changes: changes(p, p.model), unusual: p.materials.filter((x) => !models.find((m) => m.id === p.modelId)?.materials.some((y) => y.id === x.materialId)).map((x) => x.name) }));
  const [rates, { specs, services, portfolio }] = await Promise.all([ratesFor(makers.map((x) => x.m.id)), detailsOf(designers.map((x) => x.d.id))]);
  return {
    makers: makers.map((x) => ({ ...x, before: before(x.m.displayName, x.m.abn), rates: (rates.get(x.m.id) ?? []).filter((r) => r.active).sort((a, b) => a.priceCents - b.priceCents), printers: printers.filter((p) => p.makerId === x.m.id) })),
    printers: lone.map((m) => ({ ...m, printers: printers.filter((p) => p.makerId === m.id && p.verification === "pending") })),
    designers: designers.map((x) => ({ ...x, before: before(x.d.displayName), specs: specs.filter((s) => s.designerId === x.d.id).map((s) => s.name), services: services.filter((s) => s.designerId === x.d.id), work: portfolio.filter((w) => w.designerId === x.d.id) })),
  };
}
export type PrinterToCheck = Awaited<ReturnType<typeof providersToCheck>>["printers"][number]["printers"][number];

/* ------------------------------------------------------------------ orders */

const DONE: OrderStatus[] = ["completed", "cancelled", "refunded"];
const today = sql`to_char(now() at time zone 'Australia/Sydney', 'YYYY-MM-DD')`;
const openProblem = sql<boolean>`(exists (select 1 from refunds r where r.order_id = ${O.id} and ${refundNeedsUs("r")}) or exists (select 1 from reports r where r.order_id = ${O.id} and r.status = 'open') or exists (select 1 from disputes d join payments p on p.id = d.payment_id where p.checkout_id = ${O.checkoutId} and d.status not in ('won','warning_closed','prevented') and d.decision is null))`;
export const ORDER_VIEWS = { open: "Open", late: "Late", stuck: "No maker", problem: "Problems", old: "Paid long ago", done: "Finished", all: "Everything" } as const;
export type OrderViewName = keyof typeof ORDER_VIEWS;

export async function findOrders(i: { view: OrderViewName; q: string | null; page: number }) {
  const where: Record<OrderViewName, SQL | undefined> = {
    open: sql`${O.status} not in ('completed','cancelled','refunded')`, late: sql`${O.status} in ('accepted','printing') and ${O.dispatchBy} < ${today}`,
    stuck: sql`${O.status} in ('waitlisted','needs_customer','finding_maker')`, problem: openProblem, old: tooOld, done: inArray(O.status, DONE), all: undefined,
  };
  // An order nobody paid for is a bag that was left, so it is only found by searching for it.
  const rows = await db.select({ code: O.code, kind: O.kind, title: O.title, status: O.status, customer: O.customerName, email: O.email, totalCents: O.totalCents, placedAt: O.placedAt, dispatchBy: O.dispatchBy, who: sql<string | null>`coalesce(${M.displayName}, ${De.displayName})`, late: sql<boolean>`coalesce(${O.status} in ('accepted','printing') and ${O.dispatchBy} < ${today}, false)`, problem: openProblem })
    .from(O).leftJoin(M, eq(M.id, O.makerId)).leftJoin(De, eq(De.id, O.designerId))
    .where(and(i.q ? has(i.q, O.code, O.email, O.customerName, O.title, M.displayName, De.displayName) : sql`${O.placedAt} is not null`, i.q ? undefined : where[i.view]))
    .orderBy(i.view === "late" ? asc(O.dispatchBy) : i.view === "old" ? asc(O.placedAt) : desc(sql`coalesce(${O.placedAt}, ${O.createdAt})`)).limit(PAGE + 1).offset((i.page - 1) * PAGE);
  return paged(rows);
}

const AT_ONCE = 200;
/** One order with everything staff need to settle an argument about it. Its newest messages, or older ones when `asked` for page 2 and on. */
export async function staffOrder(code: string, asked = 1) {
  const [o] = await db.select().from(O).where(eq(O.code, codeOf(code)));
  if (!o) return null;
  const [events, offers, refunds, payment, [transfer], reports, emails, [part], [maker], [designer], [request], threads, [account], siblings, job] = await Promise.all([
    db.select({ id: schema.orderEvents.id, at: schema.orderEvents.createdAt, actor: schema.orderEvents.actor, who: U.name, message: schema.orderEvents.message, to: schema.orderEvents.toStatus, shown: schema.orderEvents.customerVisible }).from(schema.orderEvents).leftJoin(U, eq(U.id, schema.orderEvents.actorUserId)).where(eq(schema.orderEvents.orderId, o.id)).orderBy(desc(schema.orderEvents.createdAt), desc(schema.orderEvents.id)),
    db.select({ id: As.id, status: As.status, at: As.createdAt, respondBy: As.respondBy, respondedAt: As.respondedAt, reason: As.reason, km: As.distanceKm, earningsCents: As.earningsCents, maker: M.displayName, suburb: M.suburb, userId: M.userId, printer: sql<string>`${schema.printerModels.manufacturer} || ' ' || ${schema.printerModels.model}` })
      .from(As).innerJoin(M, eq(M.id, As.makerId)).innerJoin(schema.printers, eq(schema.printers.id, As.printerId)).innerJoin(schema.printerModels, eq(schema.printerModels.id, schema.printers.modelId)).where(eq(As.orderId, o.id)).orderBy(asc(As.createdAt)),
    refundsOf(db, o.id),
    db.select().from(P).where(eq(P.checkoutId, o.checkoutId)).orderBy(desc(P.createdAt)),
    db.select().from(T).where(eq(T.orderId, o.id)),
    db.select({ id: Rp.id, reason: Rp.reason, status: Rp.status, at: Rp.createdAt }).from(Rp).where(eq(Rp.orderId, o.id)).orderBy(desc(Rp.createdAt)),
    db.select({ id: E.id, kind: E.kind, to: E.toEmail, subject: E.subject, status: E.status, at: E.createdAt, error: E.lastError }).from(E).where(or(eq(E.orderId, o.id), o.parcelId ? sql`${E.orderId} in (select x.id from orders x where x.parcel_id = ${o.parcelId})` : undefined)).orderBy(desc(E.createdAt)).limit(60),
    o.quoteId ? db.select({
      quantity: Q.quantity, material: schema.materials.name, colour: Q.colour, quality: Q.quality, strength: Q.strength, supports: Q.supports, basis: Q.basis, askNote: Q.askNote, fileId: Q.modelFileId, filename: schema.files.filename, meshId: A.meshFileId, x: A.sizeX, y: A.sizeY, z: A.sizeZ, slug: D.slug,
      makerNote: sql<string | null>`(select h.note from manual_quotes h where h.quote_id = ${Q.id} and h.printer_id = ${Q.printerId})`,
      slicer: schema.slices.slicerVersion, seconds: schema.slices.printSeconds, grams: schema.slices.filamentGrams, layers: schema.slices.layers,
      profiles: sql<string[]>`(select array_agg(sp.name order by sp.kind) from slicer_profiles sp where sp.id in (${schema.slices.machineProfileId}, ${schema.slices.processProfileId}, ${schema.slices.filamentProfileId}))`,
    }).from(Q).innerJoin(schema.materials, eq(schema.materials.id, Q.materialId)).innerJoin(schema.files, eq(schema.files.id, Q.modelFileId)).leftJoin(A, eq(A.fileId, Q.modelFileId)).leftJoin(D, eq(D.id, Q.designId)).leftJoin(schema.slices, eq(schema.slices.id, Q.sliceId)).where(eq(Q.id, o.quoteId)) : [],
    o.makerId ? db.select({ name: M.displayName, userId: M.userId, email: U.email, suburb: M.suburb, state: M.state }).from(M).innerJoin(U, eq(U.id, M.userId)).where(eq(M.id, o.makerId)) : [],
    o.designerId ? db.select({ name: De.displayName, userId: De.userId, email: U.email, suburb: De.suburb, state: De.state }).from(De).innerJoin(U, eq(U.id, De.userId)).where(eq(De.id, o.designerId)) : [],
    o.projectId ? db.select({ id: schema.designRequests.id, code: schema.designRequests.code, description: schema.designRequests.description, stage: schema.projects.stage, scope: schema.proposals.scope, revisions: schema.proposals.revisions }).from(schema.projects).innerJoin(schema.designRequests, eq(schema.designRequests.id, schema.projects.requestId)).innerJoin(schema.proposals, eq(schema.proposals.id, schema.projects.proposalId)).where(eq(schema.projects.id, o.projectId)) : [],
    db.select({ id: schema.threads.id }).from(schema.threads).where(o.projectId ? sql`${schema.threads.requestId} = (select request_id from projects where id = ${o.projectId}) and ${schema.threads.designerId} = ${o.designerId}` : eq(schema.threads.orderId, o.id)),
    o.userId ? db.select({ id: U.id, name: U.name }).from(U).where(eq(U.id, o.userId)) : [],
    db.select({ code: O.code, title: O.title, parcelId: O.parcelId }).from(O).where(and(eq(O.checkoutId, o.checkoutId), ne(O.id, o.id))),
    jobOf(db, o),
  ]);
  const paid = payment.find((p) => ["succeeded", "partially_refunded", "refunded"].includes(p.status)) ?? payment[0] ?? null;
  const said = inArray(schema.messages.threadId, threads.map((t) => t.id)), written = threads.length ? await db.$count(schema.messages, said) : 0, talkPage = Math.max(1, Math.min(asked, Math.ceil(written / AT_ONCE)));
  const [stuck, messages, disputes] = await Promise.all([
    whyStuck(db, o),
    db.select({ id: schema.messages.id, at: schema.messages.createdAt, sender: schema.messages.sender, body: schema.messages.body, files: sql<{ id: string; name: string }[]>`coalesce((select json_agg(json_build_object('id', f.id, 'name', f.filename)) from message_files mf join files f on f.id = mf.file_id where mf.message_id = ${schema.messages.id}), '[]'::json)` }).from(schema.messages).where(said).orderBy(desc(schema.messages.createdAt), desc(schema.messages.id)).limit(AT_ONCE).offset((talkPage - 1) * AT_ONCE),
    paid ? db.select().from(Di).where(eq(Di.paymentId, paid.id)).orderBy(desc(Di.createdAt)) : [],
  ]);
  const refunded = refunds.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.amountCents, 0);
  return { order: o, stuck, events, offers, refunds, payment: paid, transfer: transfer ?? null, reports, emails, part: part ?? null, who: maker ?? designer ?? null, request: request ?? null, messages: messages.reverse(), /** Which of all the messages these are. */ talk: { page: talkPage, first: written - (talkPage - 1) * AT_ONCE - messages.length + 1, total: written }, disputes, account: account ?? null, siblings, parcel: siblings.filter((x) => o.parcelId && x.parcelId === o.parcelId), prints: job.length, share: split(o, refunded), refundedCents: refunded, leftCents: comesBack(o, job) - refunded, partOk: canPartRefund(o) };
}
export type StaffOrder = NonNullable<Awaited<ReturnType<typeof staffOrder>>>;

/* ------------------------------------------------------------------- money */

const orderOf = { code: O.code, title: O.title, kind: O.kind, customer: O.customerName, totalCents: O.totalCents, status: O.status };
export async function moneyDesk() {
  const [asked, disputes, stuck, bank, ledger, wrong] = await Promise.all([
    db.select({ r: R, ...orderOf, who: sql<string | null>`coalesce(${M.displayName}, ${De.displayName})`, backCents: refundedOn }).from(R).innerJoin(O, eq(O.id, R.orderId)).leftJoin(M, eq(M.id, O.makerId)).leftJoin(De, eq(De.id, O.designerId))
      .where(refundNeedsUs("refunds")).orderBy(asc(R.createdAt)).limit(PAGE),
    db.select({ d: Di, intent: P.paymentIntentId, livemode: P.livemode, orders: sql<{ code: string; title: string }[]>`(select json_agg(json_build_object('code', o.code, 'title', o.title)) from orders o where o.checkout_id = ${P.checkoutId})` }).from(Di).innerJoin(P, eq(P.id, Di.paymentId)).orderBy(sql`(${Di.status} not in ('won','warning_closed','prevented') and ${Di.decision} is null) desc`, desc(Di.createdAt)).limit(20),
    db.select({ t: T, ...orderOf, payee: U.name, payeeId: U.id }).from(T).innerJoin(O, eq(O.id, T.orderId)).innerJoin(U, eq(U.id, T.payeeUserId)).where(or(inArray(T.status, ["blocked", "failed", "pending"]), gt(T.sentCents, T.amountCents))).orderBy(asc(T.createdAt)).limit(PAGE),
    db.select({ p: schema.payouts, payee: U.name, payeeId: U.id }).from(schema.payouts).innerJoin(schema.payoutAccounts, eq(schema.payoutAccounts.id, schema.payouts.payoutAccountId)).innerJoin(U, eq(U.id, schema.payoutAccounts.userId)).orderBy(sql`(${schema.payouts.status} = 'failed') desc`, desc(schema.payouts.createdAt)).limit(15),
    db.select({ ...orderOf, placedAt: O.placedAt, feeCents: O.platformFeeCents, who: sql<string | null>`coalesce(${M.displayName}, ${De.displayName})`, provider: P.provider, livemode: P.livemode, refundedCents: refundedOn, sentCents: sql<number>`coalesce(${T.sentCents}, 0)::int` })
      .from(O).innerJoin(P, and(eq(P.checkoutId, O.checkoutId), inArray(P.status, ["succeeded", "partially_refunded", "refunded"]))).leftJoin(T, eq(T.orderId, O.id)).leftJoin(M, eq(M.id, O.makerId)).leftJoin(De, eq(De.id, O.designerId)).where(sql`${O.placedAt} is not null`).orderBy(desc(O.placedAt)).limit(30),
    mismatches(),
  ]);
  return { asked, disputes, owed: stuck.filter(({ t }) => !t.providerTransferId), over: stuck.filter(({ t }) => t.sentCents > t.amountCents), bank, ledger: ledger.map((o) => ({ ...o, ...split({ ...o, platformFeeCents: o.feeCents }, o.refundedCents) })), wrong };
}

/** Compares our own records with each other. Anything listed here means money and orders disagree. */
export async function mismatches() {
  const { rows } = await db.execute<{ problem: string; code: string | null; detail: string }>(sql`
    select 'A payment arrived but no order was placed' as problem, null as code, p.session_id as detail from payments p where p.status = 'succeeded' and not exists (select 1 from orders o where o.checkout_id = p.checkout_id and o.placed_at is not null)
    union all select 'An order was placed without a payment', o.code, o.title from orders o where o.placed_at is not null and not exists (select 1 from payments p where p.checkout_id = o.checkout_id and p.status in ('succeeded','partially_refunded','refunded'))
    union all select 'The orders do not add up to the payment', min(o.code), 'Paid ' || max(p.amount_cents) || ' cents, ordered ' || sum(o.total_cents) from orders o join payments p on p.checkout_id = o.checkout_id and p.status in ('succeeded','partially_refunded','refunded') where o.placed_at is not null group by p.id having sum(o.total_cents) <> max(p.amount_cents)
    union all select 'A finished order has nothing set aside for the maker or designer', o.code, o.title from orders o where o.status = 'completed' and not exists (select 1 from transfers t where t.order_id = o.id)
    union all select 'A maker or designer was paid for an order that was refunded in full', o.code, o.title from orders o join transfers t on t.order_id = o.id where o.status = 'refunded' and t.status = 'paid' and t.amount_cents > 0
    union all select 'More was refunded than was paid', null, p.session_id from payments p where p.refunded_cents > p.amount_cents
    union all select 'The refunds do not add up to what the payment shows', null, p.session_id from payments p left join refunds r on r.payment_id = p.id and r.status = 'succeeded' group by p.id having coalesce(sum(r.amount_cents), 0) <> p.refunded_cents
    union select 'A refund was made in Stripe that is not on any order', null, (w.o->>'id') || ', ' || (w.o->>'amount') || ' cents' from (select payload->'data'->'object' as o from webhook_events where type in ('refund.created','refund.updated') and processed_at is not null) w
      where w.o->>'status' = 'succeeded' and not exists (select 1 from refunds r where r.provider_refund_id = w.o->>'id')
        and not exists (select 1 from webhook_events later where later.type like 'refund.%' and later.payload->'data'->'object'->>'id' = w.o->>'id' and later.payload->'data'->'object'->>'status' in ('failed', 'canceled'))
    limit 50`);
  return rows;
}

/* --------------------------------------------------------- reports, reviews */

/** Paid orders for a design that are still to be posted or collected. Taking it down does not stop them, so staff have to know. */
const unposted = sql<number>`(select count(*)::int from orders o join quotes q on q.id = o.quote_id where q.design_id = ${D.id} and o.status in ('finding_maker', 'waitlisted', 'needs_customer', 'accepted', 'printing', 'ready'))`;

export async function reportsDesk(i: { q: string | null; page: number }) {
  const review = { id: Rv.id, rating: Rv.rating, body: Rv.body, author: Rv.authorName, status: Rv.status, at: Rv.createdAt, code: O.code, about: sql<string | null>`coalesce(${M.displayName}, ${De.displayName})` };
  const [open, reviews] = await Promise.all([
    db.select({ id: Rp.id, reason: Rp.reason, at: Rp.createdAt, reporter: U.name, review, design: { id: D.id, slug: D.slug, title: D.title, status: D.status, unposted }, order: { id: sql<string | null>`held.id`, code: sql<string | null>`held.code`, title: sql<string | null>`held.title`, totalCents: sql<number | null>`held.total_cents` } })
      .from(Rp).leftJoin(U, eq(U.id, Rp.reporterUserId)).leftJoin(Rv, eq(Rv.id, Rp.reviewId)).leftJoin(O, eq(O.id, Rv.orderId)).leftJoin(M, eq(M.id, Rv.makerId)).leftJoin(De, eq(De.id, Rv.designerId)).leftJoin(D, eq(D.id, Rp.designId)).leftJoin(sql`orders held`, sql`held.id = ${Rp.orderId}`)
      .where(eq(Rp.status, "open")).orderBy(sql`${Rp.orderId} is null`, asc(Rp.createdAt)).limit(PAGE),
    db.select(review).from(Rv).innerJoin(O, eq(O.id, Rv.orderId)).leftJoin(M, eq(M.id, Rv.makerId)).leftJoin(De, eq(De.id, Rv.designerId)).where(i.q ? has(i.q, Rv.body, Rv.authorName, O.code, M.displayName, De.displayName) : undefined).orderBy(desc(Rv.createdAt)).limit(PAGE + 1).offset((i.page - 1) * PAGE),
  ]);
  return { open, reviews: paged(reviews) };
}

/* ----------------------------------------------------------------- designs */

export const DESIGN_VIEWS = { pending_review: "To check", published: "Listed", featured: "On the homepage", hidden: "Not listed" } as const;
export type DesignViewName = keyof typeof DESIGN_VIEWS;
export async function findDesigns(i: { view: DesignViewName; q: string | null; source: string | null; page: number }) {
  const rows = await db.select({
    id: D.id, slug: D.slug, title: D.title, summary: D.summary, status: D.status, creator: D.creatorName, creatorId: D.creatorId, sourceUrl: D.sourceUrl, imagePath: D.imagePath, imageFileId: D.imageFileId, imageNote: D.imageNote, tint: D.tint, rank: D.featuredRank, category: schema.categories.name, licenceId: D.licenceId, licence: schema.licences.name, sold: schema.licences.allowsPaidPrinting, source: S.name, at: D.createdAt, resized: sql<boolean>`exists (select 1 from files f where f.id = ${D.modelFileId} and f.resized_from is not null)`,
    fileId: D.modelFileId, reading: A.status, readError: A.error, meshId: A.meshFileId, x: A.sizeX, y: A.sizeY, z: A.sizeZ, triangles: A.triangles, watertight: A.watertight, issues: A.issues, reports: sql<number>`(select count(*)::int from reports r where r.design_id = ${D.id} and r.status = 'open')`,
    printed: sql<number>`(select count(*)::int from orders o join quotes q on q.id = o.quote_id where q.design_id = ${D.id} and o.placed_at is not null)`, unposted,
  }).from(D).innerJoin(schema.licences, eq(schema.licences.id, D.licenceId)).innerJoin(schema.categories, eq(schema.categories.id, D.categoryId)).innerJoin(S, eq(S.id, D.sourceId)).leftJoin(A, eq(A.fileId, D.modelFileId))
    .where(and(i.view === "featured" ? sql`${D.featuredRank} is not null and ${D.status} = 'published'` : eq(D.status, i.view), i.source ? eq(D.sourceId, i.source) : undefined, i.q ? has(i.q, D.title, D.creatorName, D.summary) : undefined))
    .orderBy(...(i.view === "featured" ? [asc(D.featuredRank)] : i.view === "pending_review" ? [sql`${D.creatorId} is null`, asc(D.createdAt)] : [desc(D.updatedAt)])).limit(PAGE + 1).offset((i.page - 1) * PAGE);
  return paged(rows);
}
export type DesignRow = Awaited<ReturnType<typeof findDesigns>>["rows"][number];

/** Where designs come from, whether we may import them, and how the last few tries went. */
export async function sourcesHealth() {
  const [sources, runs, counts] = await Promise.all([
    db.select().from(S).orderBy(asc(S.name)),
    db.execute<{ id: string; source_id: string; status: string; started_at: Date; seen: number; created: number; updated: number; duplicates: number; skipped: number; error: string | null }>(sql`select * from (select r.*, row_number() over (partition by source_id order by started_at desc) as n from design_sync_runs r) x where n <= 3 order by started_at desc`),
    db.select({ id: D.sourceId, listed: sql<number>`count(*) filter (where ${D.status} = 'published')::int`, waiting: sql<number>`count(*) filter (where ${D.status} = 'pending_review')::int` }).from(D).groupBy(D.sourceId),
  ]);
  return sources.map((s) => ({ ...s, runs: runs.rows.filter((r) => r.source_id === s.id), listed: counts.find((c) => c.id === s.id)?.listed ?? 0, waiting: counts.find((c) => c.id === s.id)?.waiting ?? 0 }));
}

/* ------------------------------------------------------------------ people */

export const PEOPLE_VIEWS = { all: "Everyone", makers: "Makers", designers: "Designers", staff: "Staff" } as const;
export type PeopleViewName = keyof typeof PEOPLE_VIEWS;
/** In a query: an email they used before. The log keeps the old one each time somebody changes theirs. */
const usedBefore = (q: string) => sql`exists (select 1 from audit_log where ${schema.auditLog.actorUserId} = ${U.id} and ${schema.auditLog.action} = 'user.email' and ${has(q, schema.auditLog.target)})`;
export async function findPeople(i: { view: PeopleViewName; q: string | null; page: number }) {
  const rows = await db.select({
    id: U.id, name: U.name, email: U.email, confirmed: U.emailVerified, role: U.role, isDemo: U.isDemo, at: U.createdAt, maker: M.displayName, makerStatus: M.status, makerPaused: M.pausedAt, designer: De.displayName, designerStatus: De.status, designerPaused: De.pausedAt,
    orders: sql<number>`(select count(*)::int from orders o where o.user_id = ${U.id} and o.placed_at is not null)`,
  }).from(U).leftJoin(M, eq(M.userId, U.id)).leftJoin(De, eq(De.userId, U.id))
    .where(and(i.view === "makers" ? sql`${M.id} is not null` : i.view === "designers" ? sql`${De.id} is not null` : i.view === "staff" ? ne(U.role, "member") : undefined, i.q ? or(has(i.q, U.name, U.email, M.displayName, De.displayName, M.suburb, De.suburb), usedBefore(i.q)) : undefined))
    .orderBy(desc(U.createdAt)).limit(PAGE + 1).offset((i.page - 1) * PAGE);
  return paged(rows);
}

export async function staffPerson(id: string) {
  const [u] = await db.select().from(U).where(eq(U.id, id));
  if (!u) return null;
  const [[maker], [designer], [account], bought, listed, log] = await Promise.all([
    db.select().from(M).where(eq(M.userId, id)), db.select().from(De).where(eq(De.userId, id)), db.select().from(schema.payoutAccounts).where(eq(schema.payoutAccounts.userId, id)),
    db.select({ code: O.code, title: O.title, status: O.status, totalCents: O.totalCents, placedAt: O.placedAt }).from(O).where(and(eq(O.userId, id), sql`${O.placedAt} is not null`)).orderBy(desc(O.placedAt)).limit(20),
    db.select({ n: sql<number>`count(*)::int` }).from(D).where(eq(D.creatorId, id)),
    db.select({ id: schema.auditLog.id, at: schema.auditLog.createdAt, action: schema.auditLog.action, target: schema.auditLog.target, detail: schema.auditLog.detail, by: U.name }).from(schema.auditLog).leftJoin(U, eq(U.id, schema.auditLog.actorUserId)).where(sql`${schema.auditLog.target} in (${u.email}, (select display_name from makers where user_id = ${id}), (select display_name from designers where user_id = ${id})) or (${schema.auditLog.actorUserId} = ${id} and ${schema.auditLog.action} = 'user.email')`).orderBy(desc(schema.auditLog.createdAt)).limit(20),
  ]);
  const work = async (col: typeof O.makerId | typeof O.designerId, pid: string | undefined) => (pid ? db.select({ code: O.code, title: O.title, status: O.status, totalCents: O.totalCents, placedAt: O.placedAt }).from(O).where(eq(col, pid)).orderBy(desc(O.placedAt)).limit(20) : []);
  const [printers, record, made, designed] = await Promise.all([
    maker ? printersOf([maker.id], false) : [],
    // How a maker answers offers says more about them than how many printers they own.
    maker ? db.select({ status: As.status, n: sql<number>`count(*)::int` }).from(As).where(eq(As.makerId, maker.id)).groupBy(As.status) : [],
    work(O.makerId, maker?.id), work(O.designerId, designer?.id),
  ]);
  return { user: { id: u.id, name: u.name, email: u.email, confirmed: u.emailVerified, role: u.role, isDemo: u.isDemo, at: u.createdAt }, maker: maker ?? null, designer: designer ?? null, account: account ?? null, bought, listed: listed[0]?.n ?? 0, printers, record, made, designed, log };
}

/* ------------------------------------------------------------------ system */

export const MAIL_VIEWS = { all: "Everything", held: "Held", failed: "Failed", sent: "Sent" } as const;
export type MailViewName = keyof typeof MAIL_VIEWS;
export async function findEmails(i: { view: MailViewName; q: string | null; page: number }) {
  const rows = await db.select({ id: E.id, kind: E.kind, to: E.toEmail, subject: E.subject, status: E.status, at: E.createdAt, sentAt: E.sentAt, attempts: E.attempts, error: E.lastError }).from(E)
    .where(and(i.view === "held" ? eq(E.status, "held") : i.view === "failed" ? inArray(E.status, ["failed", "bounced"]) : i.view === "sent" ? inArray(E.status, ["sent", "delivered"]) : undefined, i.q ? has(i.q, E.toEmail, E.subject, E.kind) : undefined))
    .orderBy(desc(E.createdAt)).limit(PAGE + 1).offset((i.page - 1) * PAGE);
  return paged(rows);
}

/** Private links in a customer's email would let staff act as them. They are only shown for email this site could not send, and never in production. */
export const maySeeLinks = (e: { status: string }) => env().NODE_ENV !== "production" && e.status === "held";
const KEYS = /https?:\/\/[^\s"]*(?:\/(?:o|r)\/[A-Z]-[A-Z0-9]+\/|token=)[^\s"]+/g;
export async function readEmail(id: string) {
  const [e] = await db.select().from(E).where(eq(E.id, id));
  if (!e) return null;
  const open = maySeeLinks(e), hides = !open && (HOLDS_A_KEY.has(e.kind) || KEYS.test(e.textBody));
  KEYS.lastIndex = 0;
  return { id: e.id, kind: e.kind, to: e.toEmail, subject: e.subject, status: e.status, at: e.createdAt, sentAt: e.sentAt, attempts: e.attempts, error: e.lastError, providerId: e.providerId, orderId: e.orderId, hides, /** Not once its private link was wiped. */ canSend: ["held", "failed"].includes(e.status) && !!e.html, body: open ? e.textBody : e.textBody.replace(KEYS, "(private link hidden)") };
}

/** A refund that gave up is on the money page instead, where it can be sent again. */
export const deadJobs = () => db.select({ id: schema.jobs.id, kind: schema.jobs.kind, payload: schema.jobs.payload, attempts: schema.jobs.attempts, error: schema.jobs.lastError, at: schema.jobs.finishedAt }).from(schema.jobs).where(and(eq(schema.jobs.status, "dead"), ne(schema.jobs.kind, "payment.refund"))).orderBy(desc(schema.jobs.finishedAt)).limit(PAGE);
export const badHooks = () => db.select({ id: schema.webhookEvents.id, provider: schema.webhookEvents.provider, type: schema.webhookEvents.type, at: schema.webhookEvents.receivedAt, error: schema.webhookEvents.error }).from(schema.webhookEvents).where(and(isNull(schema.webhookEvents.processedAt), sql`${schema.webhookEvents.receivedAt} < now() - interval '10 minutes'`)).orderBy(desc(schema.webhookEvents.receivedAt)).limit(20);
export const slicerInUse = () => db.select({ slicer: schema.slicerProfiles.slicer, version: schema.slicerProfiles.slicerVersion, profiles: sql<number>`count(*)::int`, printers: sql<number>`count(distinct ${schema.slicerProfiles.modelId})::int` }).from(schema.slicerProfiles).where(eq(schema.slicerProfiles.isCurrent, true)).groupBy(schema.slicerProfiles.slicer, schema.slicerProfiles.slicerVersion);
export async function staffLog(page: number) {
  return paged(await db.select({ id: schema.auditLog.id, at: schema.auditLog.createdAt, by: U.name, action: schema.auditLog.action, target: schema.auditLog.target, detail: schema.auditLog.detail }).from(schema.auditLog).leftJoin(U, eq(U.id, schema.auditLog.actorUserId)).where(ne(schema.auditLog.action, "user.email")).orderBy(desc(schema.auditLog.createdAt)).limit(PAGE + 1).offset((page - 1) * PAGE));
}
