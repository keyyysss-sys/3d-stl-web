import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { codeOf } from "../../lib/typed";
import { db, schema } from "../db";
import { Refused } from "../errors";
import { needsFiles, openProblem } from "../orders/core";
import { historyFor } from "../orders/history";
import { firstName } from "../orders/maker-view";
import { refundedOn, split } from "../payments/split";
import { detailsOf, type Designer } from "../people/designers";
import { studentOf } from "../people/students";
import { designerForUser, getRequestForDesigner } from "./service";
import { deliveriesOf } from "./view";

const { requestInvites: Inv, designRequests: Req, proposals: Prop, projects: Proj, orders: O, threads: T, files: F, designRequestFiles: RF, transfers: X } = schema;

/** The first photo on a brief, which says more than its title does. */
const cover = sql<string | null>`(select f.id from design_request_files rf join files f on f.id = rf.file_id where rf.request_id = ${Req.id} and f.content_type like 'image/%' and f.content_type <> 'image/heic' limit 1)`;
const unread = sql<boolean>`coalesce(${T.lastMessageAt} > coalesce(${T.providerReadAt}, 'epoch'), false)`;

/** Everything a designer has been asked, has quoted on, or is working on. Customers are first names only. What is finished comes last, so it is what a long list leaves out. */
export async function designerWork(d: Designer) {
  const drawing = sql`${O.status} in ('in_progress', 'delivered')`;
  const [briefs, projects] = await Promise.all([
    db.select({
      code: Req.code, title: Req.title, kind: Req.kind, urgency: Req.urgency, budgetCents: Req.budgetCents, status: Req.status, name: Req.name, sort: schema.specialisations.name, askedAt: Inv.createdAt, declinedAt: Inv.declinedAt,
      priceCents: Prop.priceCents, days: Prop.deliveryDays, quotedAt: Prop.createdAt, cover, unread, hired: Proj.designerId, stage: Proj.stage,
    }).from(Inv).innerJoin(Req, eq(Req.id, Inv.requestId)).innerJoin(schema.specialisations, eq(schema.specialisations.id, Req.specialisationId))
      .leftJoin(Prop, and(eq(Prop.requestId, Req.id), eq(Prop.designerId, d.id), inArray(Prop.status, ["submitted", "accepted"]))).leftJoin(T, and(eq(T.requestId, Req.id), eq(T.designerId, d.id))).leftJoin(Proj, eq(Proj.requestId, Req.id))
      .where(eq(Inv.designerId, d.id)).orderBy(sql`${Req.status} <> 'open'`, desc(Inv.createdAt)).limit(200),
    db.select({ code: O.code, title: O.title, status: O.status, stage: Proj.stage, dueOn: Proj.dueOn, name: O.customerName, totalCents: O.totalCents, platformFeeCents: O.platformFeeCents, back: refundedOn, completedAt: O.completedAt, updatedAt: O.updatedAt, cover, unread, paid: X.status })
      .from(O).innerJoin(Proj, eq(Proj.id, O.projectId)).innerJoin(Req, eq(Req.id, Proj.requestId)).leftJoin(T, and(eq(T.requestId, Req.id), eq(T.designerId, d.id))).leftJoin(X, eq(X.orderId, O.id))
      .where(and(eq(O.kind, "design"), eq(O.designerId, d.id), sql`${O.placedAt} is not null`)).orderBy(sql`not ${drawing}`, sql`case when ${drawing} then ${Proj.dueOn} end`, desc(O.updatedAt)).limit(200),
  ]);
  const tidy = <R extends { name: string; cover: string | null }>({ name, cover: c, ...r }: R) => ({ ...r, customer: firstName(name), image: c ? `/api/files/${c}` : null });
  const mine = briefs.map(tidy), jobs = projects.map(({ totalCents, platformFeeCents, back, ...p }) => tidy({ ...p, earningsCents: split({ status: p.status, totalCents, platformFeeCents }, back).providerCents }));
  const taken = (b: (typeof mine)[number]) => !!b.hired && b.stage !== "awaiting_payment", live = d.status === "active";
  return {
    asked: mine.filter((b) => live && b.status === "open" && !b.declinedAt && !b.priceCents && !taken(b)),
    quoted: mine.filter((b) => live && b.status === "open" && !b.declinedAt && b.priceCents && !taken(b)),
    active: jobs.filter((p) => ["in_progress", "delivered"].includes(p.status)),
    done: jobs.filter((p) => !["in_progress", "delivered"].includes(p.status)),
    missed: mine.filter((b) => !b.declinedAt && (b.status === "closed" || (taken(b) && b.hired !== d.id))).slice(0, 25),
  };
}
export type AskedBrief = Awaited<ReturnType<typeof designerWork>>["asked"][number];
export type DesignJob = Awaited<ReturnType<typeof designerWork>>["active"][number];

export async function briefsWaiting(designerId: string): Promise<number> {
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(Inv).innerJoin(Req, eq(Req.id, Inv.requestId))
    .where(and(eq(Inv.designerId, designerId), isNull(Inv.declinedAt), eq(Req.status, "open"), sql`exists (select 1 from designers d where d.id = ${designerId} and d.status = 'active')`, sql`not exists (select 1 from proposals p where p.request_id = ${Req.id} and p.designer_id = ${designerId} and p.status in ('submitted','accepted'))`));
  return n.n;
}

const filesOn = (requestId: string) => db.select({ id: F.id, filename: F.filename, bytes: F.bytes, contentType: F.contentType, meshId: schema.modelAnalyses.meshFileId, x: schema.modelAnalyses.sizeX, y: schema.modelAnalyses.sizeY, z: schema.modelAnalyses.sizeZ })
  .from(RF).innerJoin(F, eq(F.id, RF.fileId)).leftJoin(schema.modelAnalyses, eq(schema.modelAnalyses.fileId, F.id)).where(eq(RF.requestId, requestId)).orderBy(asc(F.createdAt), asc(F.id));

/** What the brief says, without the customer's email or full name. The brief form promises designers never get those. */
const words = (r: typeof Req.$inferSelect, kind: string) => ({
  code: r.code, title: r.title, kind: r.kind, sort: kind, description: r.description, whatBroke: r.whatBroke, productModel: r.productModel, measurements: r.measurements, budgetCents: r.budgetCents, urgency: r.urgency, at: r.createdAt, customer: firstName(r.name),
});

/** One brief, as a designer who was asked sees it. */
export async function designerBrief(userId: string, code: string) {
  const { designer, request: r, invite } = await getRequestForDesigner(userId, code);
  const [[kind], files, quotes, [project], [thread]] = await Promise.all([
    db.select({ name: schema.specialisations.name }).from(schema.specialisations).where(eq(schema.specialisations.id, r.specialisationId)), filesOn(r.id),
    db.select().from(Prop).where(and(eq(Prop.requestId, r.id), eq(Prop.designerId, designer.id))).orderBy(desc(Prop.createdAt)),
    db.select().from(Proj).where(eq(Proj.requestId, r.id)), db.select({ id: T.id, last: T.lastMessageAt }).from(T).where(and(eq(T.requestId, r.id), eq(T.designerId, designer.id))),
  ]);
  const paid = project && project.stage !== "awaiting_payment" ? project : null;
  const [order] = paid?.designerId === designer.id ? await db.select({ id: O.id, code: O.code, status: O.status }).from(O).where(and(eq(O.projectId, paid.id), eq(O.kind, "design"), sql`${O.placedAt} is not null`)).orderBy(desc(O.createdAt)).limit(1) : [];
  const live = quotes.find((q) => q.status === "submitted" || q.status === "accepted") ?? null;
  return {
    designer, brief: words(r, kind.name), files: files.map(({ x, y, z, ...f }) => ({ ...f, size: x ? ([x, y!, z!] as [number, number, number]) : null })), threadId: thread?.id ?? null, talked: !!thread?.last,
    quote: live && { priceCents: live.priceCents, deliveryDays: live.deliveryDays, revisions: live.revisions, scope: live.scope, at: live.createdAt }, projectCode: order?.code ?? null, dropped: r.status === "closed",
    filesOpen: !invite.declinedAt && (order ? needsFiles(order.status, await openProblem(db, order.id)) : r.status === "open" && designer.status === "active"),
    state: invite.declinedAt ? ("passed" as const) : order ? ("hired" as const) : paid || r.status !== "open" ? ("closed" as const) : designer.status !== "active" ? ("away" as const) : live ? ("quoted" as const) : ("open" as const),
  };
}

/** One paid project, from hired to paid. */
export async function designerProject(userId: string, code: string) {
  const designer = await designerForUser(userId);
  const [row] = designer ? await db.select({ o: O, p: Proj, r: Req, prop: Prop, kind: schema.specialisations.name }).from(O).innerJoin(Proj, eq(Proj.id, O.projectId)).innerJoin(Req, eq(Req.id, Proj.requestId)).innerJoin(Prop, eq(Prop.id, Proj.proposalId))
    .innerJoin(schema.specialisations, eq(schema.specialisations.id, Req.specialisationId)).where(and(eq(O.code, codeOf(code)), eq(O.kind, "design"), eq(O.designerId, designer.id), sql`${O.placedAt} is not null`)) : [];
  if (!designer || !row) throw new Refused("We could not find that project.", 404);
  const { o, p, r, prop } = row, E = schema.orderEvents;
  const [files, deliveries, events, [thread], [transfer], [review], problem, [{ back }]] = await Promise.all([
    filesOn(r.id), deliveriesOf(p.id), db.select().from(E).where(and(eq(E.orderId, o.id), eq(E.customerVisible, true))).orderBy(desc(E.createdAt)),
    db.select({ id: T.id, last: T.lastMessageAt }).from(T).where(and(eq(T.requestId, r.id), eq(T.designerId, designer.id))), db.select().from(X).where(eq(X.orderId, o.id)), db.select().from(schema.reviews).where(eq(schema.reviews.orderId, o.id)), openProblem(db, o.id), db.select({ back: refundedOn }).from(O).where(eq(O.id, o.id)),
  ]);
  const customer = firstName(r.name), history = historyFor(events, customer), share = split(o, back);
  const wanted = p.stage === "changes_requested" ? (history.find((e) => e.message.startsWith(`${customer} asked for changes: `))?.message.split(" asked for changes: ")[1] ?? null) : null;
  return {
    mat: designer.mat,
    order: { code: o.code, title: o.title, status: o.status, placedAt: o.placedAt, totalCents: o.totalCents, commissionCents: share.commissionCents, earningsCents: share.providerCents, backCents: o.totalCents - share.leftCents },
    project: { stage: p.stage, dueOn: p.dueOn, revisionsUsed: p.revisionsUsed, revisions: prop.revisions, scope: prop.scope, days: prop.deliveryDays, approvedAt: p.approvedAt, checkBy: p.stage === "delivered" && o.deliveredAt ? new Date(o.deliveredAt.getTime() + POLICY.designReviewDays * 86_400_000) : null },
    brief: words(r, row.kind), files, filesOpen: needsFiles(o.status, problem), deliveries, wanted, history, threadId: thread?.id ?? null, talked: !!thread?.last, problem,
    transfer: transfer ? { status: transfer.status, amountCents: transfer.amountCents, sentCents: transfer.sentCents, reason: transfer.blockedReason, paidAt: transfer.paidAt } : null,
    review: review?.status === "published" ? { rating: review.rating, body: review.body } : null,
  };
}
export type DesignerProjectView = Awaited<ReturnType<typeof designerProject>>;

/** What a designer still has to fill in before they can be checked. */
export async function studioSetup(d: Designer | undefined, userId: string) {
  if (!d) return { profile: false, services: 0, work: 0, payouts: false };
  const [[s], [w], [acct]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(schema.designerServices).where(and(eq(schema.designerServices.designerId, d.id), eq(schema.designerServices.active, true))),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.portfolioItems).where(eq(schema.portfolioItems.designerId, d.id)),
    db.select().from(schema.payoutAccounts).where(eq(schema.payoutAccounts.userId, userId)),
  ]);
  return { profile: true, services: s.n, work: w.n, payouts: !!acct?.transfersActive };
}

/** What a designer can edit about themselves, in the shape the forms want. */
export async function studioPage(d: Designer) {
  const { specs, services, portfolio } = await detailsOf([d.id]);
  return {
    studio: { displayName: d.displayName, into: d.into, mat: d.mat, company: d.company, headline: d.headline, bio: d.bio, yearsExperience: d.yearsExperience, software: d.software, hourlyRateCents: d.hourlyRateCents, minimumProjectCents: d.minimumProjectCents, availability: d.availability, suburb: d.suburb, state: d.state, postcode: d.postcode, links: d.links, specialisationIds: specs.map((s) => s.id),
      study: d.schoolEmail ? { course: d.course!, school: d.school!, email: d.schoolEmail, confirmed: !!studentOf(d) } : null },
    services: services.map((s) => ({ id: s.id, title: s.title, description: s.description, pricing: s.pricing, priceCents: s.priceCents, deliveryDays: s.deliveryDays })),
    work: portfolio.map((p) => ({ id: p.id, title: p.title, description: p.description, image: p.imagePath ?? (p.imageFileId ? `/api/files/${p.imageFileId}` : null), externalUrl: p.externalUrl })),
  };
}
