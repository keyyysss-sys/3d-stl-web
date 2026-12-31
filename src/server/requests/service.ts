import { and, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { date, money } from "../../lib/format";
import { humanCode, uuidv7 } from "../../lib/ids";
import { codeOf } from "../../lib/typed";
import { db, schema, type Tx } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import { getFile, ownsFile, startAnalysis, type Viewer } from "../files/service";
import { limit } from "../limits";
import { formatFromName } from "../mesh/types";
import { closeEarlierAttempts } from "../orders/attempts";
import { CHANGED, openCheckout } from "../orders/checkout";
import { hashToken, lockOrder, move, O, orderToken, requestLink, site, tokenMatches, userEmail } from "../orders/core";
import { scheduleFinish } from "../orders/finish";
import { finishOrder, openRefund } from "../payments/service";
import { platformFee } from "../quotes/pricing";
import { inPlay, standing, tellNobody } from "./asked";

const { designRequests: Req, requestInvites: Inv, proposals: Prop, projects: Proj, designers: D } = schema;
export type DesignRequest = typeof Req.$inferSelect;

export type NewRequest = {
  kind: DesignRequest["kind"]; specialisationId: string; title: string; description: string; name: string; /** Only when we know it already. They are asked for it when they hire somebody. */ email?: string | null;
  whatBroke?: string | null; productModel?: string | null; measurements?: string | null; budgetCents?: number | null; urgency: DesignRequest["urgency"];
  fileIds: string[]; designerIds: string[];
};

/** How many people can have a brief at one time. Whoever drops out leaves room for somebody else. */
export const MAX_INVITES = 5;
const CLOSED = "You closed this brief. Use “Ask again” to start a new one with the same words.";

/** Saves a brief and sends it to the designers the customer picked. Nobody else can read it. `again` means our answer to an earlier try never reached them. */
export async function createRequest(viewer: Viewer, i: NewRequest, again = false): Promise<DesignRequest> {
  if (i.designerIds.length > MAX_INVITES) throw new Refused(`You can ask up to ${MAX_INVITES} designers at once.`);
  for (const id of i.fileIds) {
    const f = await getFile(id);
    if (!f || f.status !== "stored" || !ownsFile(f, viewer)) throw new Refused("One of your files did not finish uploading. Please add it again.");
  }
  return saveRequest(viewer, i, again);
}

/** Their newest brief, if it is this very one: the first try did arrive. */
async function arrived(tx: Tx, viewer: Viewer, { fileIds, designerIds: _d, ...words }: NewRequest): Promise<DesignRequest | null> {
  const [r] = await tx.select().from(Req).where(and(eq(Req.visitorId, viewer.visitorId!), gt(Req.createdAt, new Date(Date.now() - 3600_000)))).orderBy(desc(Req.createdAt)).limit(1);
  if (!r || Object.entries(words).some(([k, v]) => r[k as keyof typeof words] !== (v ?? null))) return null;
  const files = await tx.select().from(schema.designRequestFiles).where(eq(schema.designRequestFiles.requestId, r.id));
  return files.length === fileIds.length && files.every((f) => fileIds.includes(f.fileId)) ? r : null;
}

/** Starts again with the same words and files, so nobody has to write a brief twice because a project ended. */
export async function copyRequest(viewer: ReqViewer, code: string): Promise<DesignRequest> {
  const r = await getRequestFor({ ...viewer, staff: false }, code);
  const [p] = await db.select().from(Proj).where(eq(Proj.requestId, r.id));
  if (p?.stage !== "cancelled" && r.status !== "closed") throw new Refused("This brief is still in use. Message your designer instead.", 409);
  const files = await db.select().from(schema.designRequestFiles).where(eq(schema.designRequestFiles.requestId, r.id));
  const { kind, specialisationId, title, description, name, email, whatBroke, productModel, measurements, budgetCents, urgency } = r;
  return saveRequest({ ...viewer, userId: viewer.userId ?? r.userId }, { kind, specialisationId, title, description, name, email, whatBroke, productModel, measurements, budgetCents, urgency, fileIds: files.map((f) => f.fileId), designerIds: [] });
}

async function saveRequest(viewer: Viewer, i: NewRequest, again = false): Promise<DesignRequest> {
  if (!viewer.visitorId) throw new Refused("Please allow cookies so we can keep your request.");
  const id = uuidv7();
  return db.transaction(async (tx) => {
    // One at a time, so a second try finds the first.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`brief:${viewer.visitorId}`}))`);
    const sent = again && (await arrived(tx, viewer, i));
    if (sent) return sent;
    const { fileIds, designerIds, ...fields } = i;
    const [r] = await tx.insert(Req).values({ ...fields, id, code: humanCode("R"), visitorId: viewer.visitorId!, userId: viewer.userId, accessTokenHash: hashToken(orderToken(id)) }).returning();
    if (fileIds.length) await tx.insert(schema.designRequestFiles).values(fileIds.map((fileId) => ({ requestId: r.id, fileId })));
    if (designerIds.length) await invite(tx, r, designerIds);
    await received(tx, r, designerIds.length);
    return r;
  });
}

/** Also their way back to the brief from another device, so it goes out again if they correct the address. */
async function received(tx: Tx, r: DesignRequest, asked: number): Promise<void> {
  if (!r.email) return;
  await sendEmail(tx, {
    kind: "request-received", to: r.email, dedupeKey: `request-received:${r.id}:${hashToken(r.email).slice(0, 12)}`, subject: `We have your brief for ${r.title}`,
    body: [asked ? `We sent it to ${asked === 1 ? "the designer" : `the ${asked} designers`} you chose. We will email you when a quote arrives.` : "It is saved. Choose the designers you would like to ask from the page below.", "You only pay when you accept a quote."],
    action: { label: "See your brief", url: requestLink(r) },
  });
}

/** A customer who would rather be told than look. Nobody has to: every answer is on the brief's own page. */
export async function writeAbout(viewer: ReqViewer, code: string, email: string): Promise<void> {
  const r = await getRequestFor({ ...viewer, staff: false }, code);
  if (r.status === "closed") throw new Refused(CLOSED, 409);
  await db.transaction(async (tx) => {
    const [now] = await tx.update(Req).set({ email }).where(eq(Req.id, r.id)).returning();
    await received(tx, now, await tx.$count(Inv, eq(Inv.requestId, r.id)));
  });
}

async function invite(tx: Tx, r: DesignRequest, designerIds: string[]): Promise<void> {
  const rows = await tx.select().from(D).where(and(inArray(D.id, designerIds), eq(D.status, "active"), isNull(D.pausedAt)));
  if (rows.length !== new Set(designerIds).size) throw new Refused("One of those designers is no longer taking work. Please choose again.", 409);
  for (const d of rows) {
    if (d.userId === r.userId) throw new Refused("You cannot send a brief to yourself.");
    const [added] = await tx.insert(Inv).values({ requestId: r.id, designerId: d.id }).onConflictDoNothing().returning();
    if (!added) continue;
    await tx.insert(schema.threads).values({ requestId: r.id, designerId: d.id }).onConflictDoNothing();
    const who = await userEmail(tx, d.userId);
    await notify(tx, d.userId, { title: `New brief: ${r.title}`, body: r.budgetCents ? `Budget around ${money(r.budgetCents)}.` : "", href: `/designer/requests/${r.code}` });
    await sendEmail(tx, {
      kind: "designer-invited", to: who.email, dedupeKey: `designer-invited:${r.id}:${d.id}`, subject: `New brief: ${r.title}`,
      body: [r.description.slice(0, 400), [["Budget", r.budgetCents ? money(r.budgetCents) : "Not given"], ["When", URGENCY[r.urgency]]], `If you cannot take it on, please pass, so they can ask somebody else. After ${POLICY.designerDays} days we suggest that to them anyway.`],
      action: { label: "Read it and quote", url: site(`/designer/requests/${r.code}`) },
    });
  }
}

const URGENCY: Record<DesignRequest["urgency"], string> = { flexible: "No rush", month: "Within a month", week: "Within a week", urgent: "As soon as possible" };

export async function inviteDesigners(viewer: ReqViewer, code: string, designerIds: string[]): Promise<void> {
  const r = await getRequestFor({ ...viewer, staff: false }, code);
  if (r.status !== "open") throw new Refused(r.status === "closed" ? CLOSED : "You have already hired a designer for this.", 409);
  await db.transaction(async (tx) => {
    const now = await tx.select({ id: Inv.designerId, standing }).from(Inv).innerJoin(D, eq(D.id, Inv.designerId)).where(eq(Inv.requestId, r.id)).for("update", { of: Inv });
    if (now.filter((n) => inPlay(n.standing)).length + designerIds.filter((d) => !now.some((n) => n.id === d)).length > MAX_INVITES) throw new Refused(`You can ask up to ${MAX_INVITES} designers at a time.`);
    await invite(tx, r, designerIds);
  });
}

type ReqViewer = Viewer & { orderKeys?: Record<string, string> };

export async function getRequestFor(viewer: ReqViewer, typed: string): Promise<DesignRequest> {
  const code = codeOf(typed), [r] = await db.select().from(Req).where(eq(Req.code, code)), key = viewer.orderKeys?.[code];
  if (!r || !((viewer.userId && r.userId === viewer.userId) || (viewer.visitorId && r.visitorId === viewer.visitorId) || (key && tokenMatches(r, key)) || viewer.staff)) throw new Refused("We could not find that brief. Open it in the browser you wrote it in or from its private link, or sign in.", 404);
  return r;
}

export async function designerForUser(userId: string) {
  return (await db.select().from(D).where(eq(D.userId, userId)))[0];
}

/** A designer can read a brief only if the customer sent it to them. */
export async function getRequestForDesigner(userId: string, code: string) {
  const designer = await designerForUser(userId);
  const [row] = designer ? await db.select({ r: Req, i: Inv }).from(Req).innerJoin(Inv, and(eq(Inv.requestId, Req.id), eq(Inv.designerId, designer.id))).where(eq(Req.code, codeOf(code))) : [];
  if (!designer || !row) throw new Refused("We could not find that brief.", 404);
  return { designer, request: row.r, invite: row.i };
}

/** Once a customer is on the payment page, the price in front of them must not move. */
async function notWhilePaying(tx: Tx, requestId: string, designerId: string): Promise<void> {
  const [paying] = await tx.select({ id: O.id }).from(O).innerJoin(Proj, eq(Proj.id, O.projectId)).innerJoin(schema.checkouts, eq(schema.checkouts.id, O.checkoutId))
    .where(and(eq(Proj.requestId, requestId), eq(O.designerId, designerId), eq(O.status, "awaiting_payment"), eq(schema.checkouts.status, "open"), gt(schema.checkouts.expiresAt, new Date()))).limit(1);
  if (paying) throw new Refused("They have chosen your quote and are paying for it now, so it cannot change. Send them a message if something is wrong.", 409);
}

/** Lets the answers to one brief in one after the other, also when somebody presses twice, and only while the customer is still looking. */
async function whileOpen(tx: Tx, requestId: string): Promise<void> {
  const [now] = await tx.select({ status: Req.status }).from(Req).where(eq(Req.id, requestId)).for("no key update");
  if (now?.status !== "open") throw new Refused(now?.status !== "hired" ? "The customer closed this brief, so there is nothing to answer." : "The customer has already chosen a designer for this.", 409);
}

/** Customers can only hire people whose page is live, so nobody else can quote. */
function mustBeLive(d: typeof D.$inferSelect): void {
  if (d.status !== "active") throw new Refused(d.status === "suspended" ? "Your profile is suspended, so customers cannot hire you." : "We have not finished checking your profile. You can quote once that is done.", 403);
}

export async function submitProposal(userId: string, code: string, i: { priceCents: number; deliveryDays: number; scope: string; revisions: number }): Promise<void> {
  const { designer, request: r } = await getRequestForDesigner(userId, code);
  mustBeLive(designer);
  // Each one is a notice and an email to the customer, who gets only so many emails a day.
  await limit(`proposal:${designer.id}:${r.id}`, 10, 86_400, "You have changed your price for this brief many times today. Send them a message, or change it again tomorrow.");
  await db.transaction(async (tx) => {
    await whileOpen(tx, r.id);
    await notWhilePaying(tx, r.id, designer.id);
    await tx.update(Prop).set({ status: "withdrawn" }).where(and(eq(Prop.requestId, r.id), eq(Prop.designerId, designer.id), inArray(Prop.status, ["submitted", "accepted"])));
    await tx.update(Inv).set({ declinedAt: null }).where(and(eq(Inv.requestId, r.id), eq(Inv.designerId, designer.id)));
    const [p] = await tx.insert(Prop).values({ requestId: r.id, designerId: designer.id, ...i }).returning();
    await notify(tx, r.userId, { title: `${designer.displayName} quoted ${money(i.priceCents)}`, body: r.title, href: `/requests/${r.code}` });
    if (r.email) await sendEmail(tx, { kind: "quote-received", to: r.email, dedupeKey: `quote-received:${p.id}`, subject: `${designer.displayName} quoted ${money(i.priceCents)}`, body: [[["For", r.title], ["Price", money(i.priceCents)], ["Ready in", `${i.deliveryDays} days`], ["Rounds of changes", String(i.revisions)]], i.scope.slice(0, 600)], action: { label: "Compare your quotes", url: requestLink(r) } });
  });
}

/** Passing takes back any quote with it. Passing by mistake can be undone while the brief is open. */
export async function declineInvite(userId: string, code: string, undo = false): Promise<void> {
  const { designer, request: r } = await getRequestForDesigner(userId, code);
  await db.transaction(async (tx) => {
    await whileOpen(tx, r.id);
    await notWhilePaying(tx, r.id, designer.id);
    await tx.update(Prop).set({ status: "withdrawn" }).where(and(eq(Prop.requestId, r.id), eq(Prop.designerId, designer.id), inArray(Prop.status, ["submitted", "accepted"])));
    await tx.update(Inv).set({ declinedAt: undo ? null : new Date() }).where(and(eq(Inv.requestId, r.id), eq(Inv.designerId, designer.id)));
    if (!undo) await tellNobody(tx, { requestId: r.id });
  });
}

/** Hiring: agree the scope, then pay. The project starts only once payment is confirmed. This is the first time we need an email. */
export async function acceptProposal(viewer: ReqViewer, code: string, proposalId: string, typed?: string | null): Promise<{ url: string }> {
  const r = await getRequestFor({ ...viewer, staff: false }, code), email = typed || r.email;
  if (r.status === "closed") throw new Refused(CLOSED, 409);
  if (!email) throw new Refused("Enter your email, so we can send your receipt and tell you when the files are ready.");
  const [p] = await db.select().from(Prop).where(and(eq(Prop.id, proposalId), eq(Prop.requestId, r.id)));
  if (!p || p.status === "withdrawn" || p.status === "declined") throw new Refused("That quote is no longer available.", 409);
  const [existing] = await db.select().from(Proj).where(eq(Proj.requestId, r.id));
  if (existing && existing.stage !== "awaiting_payment") throw new Refused("You have already hired a designer for this.", 409);
  const [d] = await db.select().from(D).where(eq(D.id, p.designerId));
  if (d.status !== "active") throw new Refused(`${d.displayName} is no longer taking work here, so this quote cannot be used. Choose another one, or ask somebody else.`, 409);
  if (existing) await closeEarlierAttempts({ projectId: existing.id });
  const project = await db.transaction(async (tx) => {
    // Two quotes can be chosen in the same moment, in two tabs. They go one after the other.
    await tx.select({ id: Req.id }).from(Req).where(eq(Req.id, r.id)).for("no key update");
    // Choosing a different quote before paying replaces the first choice.
    await tx.update(Prop).set({ status: "submitted" }).where(and(eq(Prop.requestId, r.id), eq(Prop.status, "accepted")));
    await tx.update(Prop).set({ status: "accepted" }).where(eq(Prop.id, p.id));
    const values = { requestId: r.id, proposalId: p.id, designerId: p.designerId };
    const [row] = await tx.insert(Proj).values(values).onConflictDoUpdate({ target: Proj.requestId, set: values }).returning();
    // The other one has a payment page already. What is paid for has to be what gets made.
    if (await tx.$count(O, and(eq(O.projectId, row.id), ne(O.status, "cancelled")))) throw new Refused(CHANGED, 409);
    if (email !== r.email) await tx.update(Req).set({ email }).where(eq(Req.id, r.id));
    return row;
  });
  const fee = platformFee(p.priceCents, env().PLATFORM_FEE_BPS);
  return openCheckout({ userId: viewer.userId ?? r.userId, visitorId: viewer.visitorId ?? r.visitorId }, { name: r.name, email }, [{
    kind: "design", title: r.title, projectId: project.id, designerId: p.designerId, totalCents: p.priceCents, platformFeeCents: fee,
    price: { materialCents: 0, machineCents: 0, setupCents: 0, minimumTopUpCents: 0, itemsCents: p.priceCents, shippingCents: 0, shippingLabel: "", shippingSource: "manual", totalCents: p.priceCents, platformFeeCents: fee, earningsCents: p.priceCents - fee, gstIncludedCents: 0, grams: 0, printSeconds: 0 },
    line: { name: `Design work: ${r.title}`, detail: `By ${d.displayName}, ready in ${p.deliveryDays} days, ${p.revisions} rounds of changes`, amountCents: p.priceCents },
  }], `/requests/${r.code}`, [], async (tx) => {
    const [now] = await tx.select().from(Proj).where(eq(Proj.id, project.id)).for("update");
    // Whoever closes their account or is suspended in this moment waits for us, or we for them.
    const [able] = await tx.select({ status: D.status }).from(D).where(eq(D.id, p.designerId)).for("share");
    if (able?.status !== "active") throw new Refused(`${d.displayName} has just stopped taking work here. You have not been charged.`, 409);
    if (now.proposalId !== p.id || now.stage !== "awaiting_payment" || (await tx.$count(O, and(eq(O.projectId, project.id), ne(O.status, "cancelled"))))) throw new Refused(CHANGED, 409);
  });
}

/** The customer no longer needs it. Everyone still thinking about a price is told, so nobody works for nothing. */
export async function closeRequest(viewer: ReqViewer, code: string): Promise<void> {
  const r = await getRequestFor({ ...viewer, staff: false }, code);
  const [p] = await db.select().from(Proj).where(eq(Proj.requestId, r.id));
  if (p?.stage === "awaiting_payment") await closeEarlierAttempts({ projectId: p.id });
  await db.transaction(async (tx) => {
    const [closed] = await tx.update(Req).set({ status: "closed" }).where(and(eq(Req.id, r.id), eq(Req.status, "open"))).returning({ id: Req.id });
    if (!closed) throw new Refused("You have already hired a designer for this, so message them instead.", 409);
    await tx.update(Prop).set({ status: "declined" }).where(and(eq(Prop.requestId, r.id), inArray(Prop.status, ["submitted", "accepted"])));
    const asked = await tx.select({ userId: D.userId }).from(Inv).innerJoin(D, eq(D.id, Inv.designerId)).where(and(eq(Inv.requestId, r.id), isNull(Inv.declinedAt)));
    for (const d of asked) await notify(tx, d.userId, { title: `${r.title} is no longer needed`, body: "The customer closed this brief. You do not need to do anything.", href: `/designer/requests/${r.code}` });
  });
}

async function projectOrder(tx: Tx, code: string) {
  const [found] = await tx.select({ id: O.id }).from(O).where(and(eq(O.code, codeOf(code)), eq(O.kind, "design")));
  if (!found) throw new Refused("We could not find that project.", 404);
  const o = await lockOrder(tx, found.id);
  const [row] = await tx.select({ p: Proj, r: Req, prop: Prop }).from(Proj).innerJoin(Req, eq(Req.id, Proj.requestId)).innerJoin(Prop, eq(Prop.id, Proj.proposalId)).where(eq(Proj.id, o.projectId!));
  return { o, project: row.p, request: row.r, proposal: row.prop };
}

/** The designer hands over files. Each hand-over is a numbered version and older ones stay available. */
export async function deliverDesign(userId: string, code: string, i: { fileIds: string[]; note: string }): Promise<void> {
  const designer = await designerForUser(userId);
  if (!i.fileIds.length) throw new Refused("Add at least one file.");
  await db.transaction(async (tx) => {
    const { o, project, request } = await projectOrder(tx, code);
    if (!designer || project.designerId !== designer.id) throw new Refused("We could not find that project.", 404);
    const files = await tx.select().from(schema.files).where(and(inArray(schema.files.id, i.fileIds), eq(schema.files.ownerId, userId), eq(schema.files.status, "stored")));
    if (files.length !== i.fileIds.length) throw new Refused("One of your files did not finish uploading. Please add it again.");
    if (!files.some((f) => formatFromName(f.filename))) throw new Refused("Include at least one STL, 3MF, OBJ or STEP file, so it can be printed.");
    const past = await tx.select().from(schema.projectDeliveries).where(eq(schema.projectDeliveries.projectId, project.id));
    const version = Math.max(0, ...past.map((p) => p.version)) + 1;
    await tx.insert(schema.projectDeliveries).values(files.map((f) => ({ projectId: project.id, version, fileId: f.id, note: i.note })));
    for (const f of files) await startAnalysis(tx, f);
    const sent = await move(tx, o, "delivered", { actor: "designer", userId, message: `${designer.displayName} sent version ${version} for you to check.` }, { deliveredAt: new Date() });
    await tx.update(Proj).set({ stage: "delivered" }).where(eq(Proj.id, project.id));
    await scheduleFinish(tx, sent);
    await notify(tx, o.userId, { title: `${designer.displayName} sent your design`, body: o.title, href: `/requests/${request.code}` });
    await sendEmail(tx, { kind: "design-delivered", to: o.email, orderId: o.id, dedupeKey: `design-delivered:${project.id}:${version}`, subject: `Your design is ready to check`, body: [`${designer.displayName} has sent version ${version} of ${o.title}.`, ...(i.note ? [i.note] : []), `Approve it, or ask for changes, by ${date(new Date(Date.now() + POLICY.designReviewDays * 86_400_000))}. After that it counts as approved.`], action: { label: "Check the design", url: requestLink(request) } });
  });
}

/** A designer who cannot finish hands the project back, and the customer gets all their money back. */
export async function giveUpProject(userId: string, code: string, reason: string): Promise<void> {
  const why = reason.trim();
  if (why.length < 10) throw new Refused("Please tell the customer why, in a sentence.");
  const designer = await designerForUser(userId);
  await db.transaction(async (tx) => {
    const { o, project, request } = await projectOrder(tx, code);
    if (!designer || project.designerId !== designer.id) throw new Refused("We could not find that project.", 404);
    const next = await move(tx, o, "cancelled", { actor: "designer", userId, message: `${designer.displayName} can no longer do this, so ${money(o.totalCents)} is being refunded. They said: “${why}”` });
    await openRefund(tx, next, { amountCents: o.totalCents, reason: `Handed back by the designer: ${why}`, by: "system", approved: true });
    await tx.update(Proj).set({ stage: "cancelled" }).where(eq(Proj.id, project.id));
    await notify(tx, o.userId, { title: `${designer.displayName} can no longer do ${o.title}`, body: `${money(o.totalCents)} is being refunded. You can send the same brief to someone else.`, href: `/requests/${request.code}` });
    await sendEmail(tx, {
      kind: "design-handed-back", to: o.email, orderId: o.id, dedupeKey: `design-handed-back:${o.id}`, subject: `${designer.displayName} can no longer do ${o.title}`,
      body: [`We are sorry. ${designer.displayName} has handed your project back, and we are refunding ${money(o.totalCents)} to the card you paid with.`, `They said: “${why}”`, "Your brief and photos are saved. You can send them to another designer without writing anything again."],
      action: { label: "Ask someone else", url: requestLink(request) },
    });
  });
}

export async function askForChanges(viewer: ReqViewer, code: string, note: string): Promise<void> {
  if (note.trim().length < 10) throw new Refused("Please say what needs to change, in a sentence or two.");
  await db.transaction(async (tx) => {
    const { o, project, request, proposal } = await projectOrder(tx, code);
    await assertCustomer(viewer, request);
    if (project.revisionsUsed >= proposal.revisions) throw new Refused(`This quote included ${proposal.revisions} rounds of changes and they have been used. Message your designer to agree on more.`, 409);
    await move(tx, o, "in_progress", { actor: "customer", userId: viewer.userId, message: `You asked for changes: ${note}` });
    await tx.update(Proj).set({ stage: "changes_requested", revisionsUsed: project.revisionsUsed + 1 }).where(eq(Proj.id, project.id));
    const [d] = await tx.select().from(D).where(eq(D.id, project.designerId));
    const who = await userEmail(tx, d.userId);
    await notify(tx, d.userId, { title: `Changes asked for on ${o.title}`, body: note.slice(0, 200), href: `/designer/projects/${o.code}` });
    await sendEmail(tx, { kind: "design-changes", to: who.email, orderId: o.id, dedupeKey: `design-changes:${project.id}:${project.revisionsUsed + 1}`, subject: `Changes asked for on ${o.title}`, body: [note, `This is round ${project.revisionsUsed + 1} of ${proposal.revisions}.`], action: { label: "Open the project", url: site(`/designer/projects/${o.code}`) } });
  });
}

/** Approval finishes the project, pays the designer, and unlocks printing the file. */
export async function approveDesign(viewer: ReqViewer, code: string, fileId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const { o, project, request } = await projectOrder(tx, code);
    await assertCustomer(viewer, request);
    const [del] = await tx.select({ f: schema.files }).from(schema.projectDeliveries).innerJoin(schema.files, eq(schema.files.id, schema.projectDeliveries.fileId)).where(and(eq(schema.projectDeliveries.projectId, project.id), eq(schema.projectDeliveries.fileId, fileId)));
    if (!del || !formatFromName(del.f.filename)) throw new Refused("Choose which 3D file to approve.");
    await finishOrder(tx, o, { actor: "customer", userId: viewer.userId, message: "You approved the design, which releases payment to your designer." });
    await tx.update(Proj).set({ stage: "approved", approvedFileId: fileId, approvedAt: new Date() }).where(eq(Proj.id, project.id));
    const [d] = await tx.select().from(D).where(eq(D.id, project.designerId));
    const who = await userEmail(tx, d.userId);
    await notify(tx, d.userId, { title: `${o.title} was approved`, href: `/designer/projects/${o.code}` });
    await sendEmail(tx, { kind: "design-approved", to: who.email, orderId: o.id, dedupeKey: `design-approved:${project.id}`, subject: `${o.title} was approved`, body: [`The customer approved your files. ${money(o.totalCents - o.platformFeeCents)} is on its way to your payout balance.`], action: { label: "See your payouts", url: site("/designer/payouts") } });
    return project.id;
  });
}

async function assertCustomer(viewer: ReqViewer, r: DesignRequest): Promise<void> {
  await getRequestFor({ ...viewer, staff: false }, r.code);
}

