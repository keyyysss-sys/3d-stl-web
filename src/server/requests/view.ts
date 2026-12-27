import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { POLICY } from "../../config";
import { db, schema } from "../db";
import type { Viewer } from "../files/service";
import { formatFromName } from "../mesh/types";
import { refundsOf, requestLink } from "../orders/core";
import { detailsOf } from "../people/designers";
import { inPlay, standing } from "./asked";
import { getRequestFor, MAX_INVITES } from "./service";

const { requestInvites: Inv, proposals: Prop, projects: Proj, designers: D, projectDeliveries: Del, files: F, modelAnalyses: An, orders: O } = schema;

/** Files a designer has sent, newest version first, with what is needed to show each one in 3D. */
export async function deliveriesOf(projectId: string) {
  const rows = await db.select({ version: Del.version, note: Del.note, at: Del.createdAt, id: F.id, filename: F.filename, bytes: F.bytes, contentType: F.contentType, status: An.status, meshId: An.meshFileId, x: An.sizeX, y: An.sizeY, z: An.sizeZ, error: An.error, issues: An.issues })
    .from(Del).innerJoin(F, eq(F.id, Del.fileId)).leftJoin(An, eq(An.fileId, F.id)).where(eq(Del.projectId, projectId)).orderBy(desc(Del.version), asc(F.filename));
  return [...Map.groupBy(rows, (r) => r.version)].map(([version, files]) => ({
    version, note: files[0].note, at: files[0].at,
    files: files.map((f) => ({ id: f.id, filename: f.filename, bytes: f.bytes, printable: !!formatFromName(f.filename), reading: f.status === "queued" || f.status === "running", meshId: f.meshId, size: f.x ? ([f.x, f.y!, f.z!] as [number, number, number]) : null, problem: f.status === "failed" ? f.error : (f.issues?.find((i) => i.severity === "blocking")?.message ?? null) })),
  }));
}
export type Delivery = Awaited<ReturnType<typeof deliveriesOf>>[number];

/** Everything on the customer's brief page, from the first draft to the finished print. */
export async function requestView(viewer: Viewer & { orderKeys?: Record<string, string> }, code: string) {
  const r = await getRequestFor({ ...viewer, staff: false }, code);
  const [[kind], files, invited, proposals, [project], threads] = await Promise.all([
    db.select({ name: schema.specialisations.name }).from(schema.specialisations).where(eq(schema.specialisations.id, r.specialisationId)),
    db.select({ id: F.id, filename: F.filename, bytes: F.bytes, contentType: F.contentType }).from(schema.designRequestFiles).innerJoin(F, eq(F.id, schema.designRequestFiles.fileId)).where(eq(schema.designRequestFiles.requestId, r.id)).orderBy(asc(F.createdAt), asc(F.id)),
    db.select({ d: D, standing, at: Inv.createdAt }).from(Inv).innerJoin(D, eq(D.id, Inv.designerId)).where(eq(Inv.requestId, r.id)).orderBy(asc(Inv.createdAt), asc(D.id)),
    db.select().from(Prop).where(and(eq(Prop.requestId, r.id), inArray(Prop.status, ["submitted", "accepted"]))),
    db.select().from(Proj).where(eq(Proj.requestId, r.id)),
    db.select().from(schema.threads).where(eq(schema.threads.requestId, r.id)),
  ]);
  const { portfolio } = await detailsOf(invited.filter((i) => i.d.status === "active").map((i) => i.d.id));
  const [order] = project ? await db.select().from(O).where(and(eq(O.projectId, project.id), eq(O.kind, "design"))).orderBy(desc(O.createdAt)).limit(1) : [];
  const live = order && order.status !== "awaiting_payment" && !(order.status === "cancelled" && !order.placedAt) ? order : null;
  const [deliveries, prints, [review], [transfer], refunds, [payment], [ended]] = await Promise.all([
    project ? deliveriesOf(project.id) : [],
    project ? db.select({ code: O.code, status: O.status, at: O.placedAt }).from(O).innerJoin(schema.quotes, eq(schema.quotes.id, O.quoteId)).where(and(eq(schema.quotes.projectId, project.id), eq(O.kind, "print"))).orderBy(asc(O.createdAt)) : [],
    live ? db.select().from(schema.reviews).where(eq(schema.reviews.orderId, live.id)) : [],
    live ? db.select().from(schema.transfers).where(eq(schema.transfers.orderId, live.id)) : [],
    live ? refundsOf(db, live.id) : [],
    live ? db.select().from(schema.payments).where(eq(schema.payments.checkoutId, live.checkoutId)).orderBy(desc(schema.payments.createdAt)).limit(1) : [],
    project?.stage === "cancelled" && live ? db.select({ message: schema.orderEvents.message }).from(schema.orderEvents).where(and(eq(schema.orderEvents.orderId, live.id), eq(schema.orderEvents.toStatus, "cancelled"), eq(schema.orderEvents.customerVisible, true))).orderBy(desc(schema.orderEvents.createdAt)).limit(1) : [],
  ]);
  const agreed = project && live ? proposals.find((p) => p.id === project.proposalId) ?? null : null;
  const openProblem = refunds.some((x) => x.owed || ["requested", "approved", "processing"].includes(x.status));
  return {
    request: { code: r.code, /** Opens this page for anyone who has it, so it goes to nobody but them. */ link: requestLink(r), kind: r.kind, title: r.title, description: r.description, name: r.name, email: r.email, whatBroke: r.whatBroke, productModel: r.productModel, measurements: r.measurements, budgetCents: r.budgetCents, urgency: r.urgency, status: r.status, at: r.createdAt, specialisationId: r.specialisationId, specialisation: kind.name },
    files,
    asked: invited.map(({ d, standing: s, at }) => ({
      id: d.id, name: d.displayName, slug: d.slug, into: d.into, mat: d.mat, headline: d.headline, suburb: d.suburb, state: d.state, isDemo: d.isDemo, ratingSum: d.ratingSum, ratingCount: d.ratingCount, standing: s, at,
      /** Their page, unless they have hidden it for now. */ page: d.status === "active" && !d.pausedAt ? `/designers/${d.slug}` : undefined,
      pictures: portfolio.filter((p) => p.designerId === d.id && (p.imagePath || p.imageFileId)).slice(0, 3).map((p) => p.imagePath ?? `/api/files/${p.imageFileId}`),
      thread: threads.filter((t) => t.designerId === d.id).map((t) => ({ id: t.id, last: t.lastMessageAt, unread: !!t.lastMessageAt && t.lastMessageAt > (t.customerReadAt ?? new Date(0)) }))[0] ?? null,
      quote: proposals.filter((p) => s === "quoted" && p.designerId === d.id).map((p) => ({ id: p.id, priceCents: p.priceCents, deliveryDays: p.deliveryDays, revisions: p.revisions, scope: p.scope, at: p.createdAt }))[0] ?? null,
    })),
    room: MAX_INVITES - invited.filter((i) => inPlay(i.standing)).length,
    project: project && live && agreed ? {
      id: project.id, stage: project.stage, designerId: project.designerId, dueOn: project.dueOn, revisionsUsed: project.revisionsUsed, revisions: agreed.revisions, scope: agreed.scope, priceCents: agreed.priceCents, approvedFileId: project.approvedFileId, approvedAt: project.approvedAt, hiredAt: project.createdAt,
      order: { code: live.code, status: live.status, paidAt: live.placedAt, completedAt: live.completedAt }, settledAt: transfer?.paidAt ?? null,
      autoApproveAt: project.stage === "delivered" && live.deliveredAt ? new Date(live.deliveredAt.getTime() + POLICY.designReviewDays * 86_400_000) : null,
      review: review ? { rating: review.rating, body: review.body } : null, openProblem, refunds: refunds.filter((x) => x.status !== "failed" || x.owed).map((x) => ({ id: x.id, status: x.status, amountCents: x.amountCents, note: x.decisionNote })),
      simulated: payment?.provider === "simulated", ended: ended?.message ?? null,
    } : null,
    deliveries, prints,
  };
}
export type RequestView = Awaited<ReturnType<typeof requestView>>;

/** The eight milestones of a design project, with the day each one happened. */
export function designSteps(v: Pick<RequestView, "request" | "project" | "deliveries" | "prints" | "asked">): { label: string; at: Date | null; state: "done" | "now" | "next" }[] {
  const p = v.project, sent = v.deliveries.at(-1)?.at ?? null, printed = v.prints.find((x) => x.at)?.at ?? null;
  const settled = !!p && (["approved", "settled"].includes(p.stage) || p.order.status === "completed");
  // What each step is called once it is done, and what it is called until then.
  const path: [string, string, Date | null, boolean][] = [
    ["Brief sent", "Send your brief", v.asked[0]?.at ?? null, v.asked.length > 0],
    ["Designer chosen", "Choose a designer", p?.hiredAt ?? null, !!p],
    ["Scope and price agreed", "Agree the price", p?.order.paidAt ?? null, !!p],
    ["Designed", "Designing", null, !!sent],
    ["Files sent", p?.stage === "changes_requested" ? "Making your changes" : "Get the files", sent, !!sent && p?.stage !== "changes_requested"],
    ["You approved", "Check the files", p?.approvedAt ?? null, !!p?.approvedAt],
    ["Designer paid", "Paying your designer", p?.settledAt ?? null, settled && !!p?.settledAt],
    ["Printed near you", "Have it printed", printed, v.prints.some((x) => x.status === "completed" || x.status === "delivered")],
  ];
  const at = path.findIndex(([, , , done]) => !done);
  return path.map(([was, is, when, done], i) => { const past = done && (at === -1 || i < at); return { label: past ? was : is, at: past ? when : null, state: past ? "done" : i === at ? "now" : "next" }; });
}
