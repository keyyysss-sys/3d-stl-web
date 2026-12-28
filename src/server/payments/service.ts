import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { money } from "../../lib/format";
import { POLICY } from "../../config";
import { db, schema, type Conn } from "../db";
import { notify, sendEmail, tellStaff } from "../email/outbox";
import { describeError } from "../../lib/describe-error";
import { addDays, localClock } from "../delivery/calendar";
import { env } from "../env";
import { Refused } from "../errors";
import { formatFromName } from "../mesh/types";
import { shutCheckout } from "../orders/attempts";
import { hasOpenProblem, lockOrder, logEvent, move, O, orderLink, site, userEmail, type Order } from "../orders/core";
import { resume, speakUpBy } from "../orders/finish";
import { askAround, titles } from "../orders/parcel";
import { journeyOf, track } from "../track";
import { Declined, payments, type PaymentDriver } from "./driver";
import { payNow, queuePay, queueRefund } from "./queue";
import { refundOwed, split } from "./split";

const { payments: P, transfers: T, refunds: R, payoutAccounts: PA } = schema;
type Refund = typeof R.$inferSelect;
type Transfer = typeof T.$inferSelect;
const isUuid = (x: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);

/**
 * The only code that marks anything as paid. Called with facts from a verified webhook (or the
 * labelled simulator) and safe to call twice.
 */
export async function recordPaid(i: { sessionId: string; paymentIntentId: string; chargeId: string | null; amountCents: number; livemode: boolean }): Promise<"paid" | "already" | "late"> {
  // Counted after the money is safely recorded, so a lost statistic can never undo a payment.
  let step: (() => Promise<void>) | null = null;
  const outcome = await db.transaction(async (tx) => {
    const [pay] = await tx.select().from(P).where(eq(P.sessionId, i.sessionId)).for("update");
    if (!pay) throw new Error(`No payment for session ${i.sessionId}`);
    if (["succeeded", "partially_refunded", "refunded"].includes(pay.status)) return "already" as const;
    if (pay.amountCents !== i.amountCents) throw new Error(`Session ${i.sessionId} paid ${i.amountCents}, expected ${pay.amountCents}`);
    await tx.update(P).set({ status: "succeeded", paymentIntentId: i.paymentIntentId, chargeId: i.chargeId, livemode: i.livemode, paidAt: new Date() }).where(eq(P.id, pay.id));
    const [c] = await tx.select().from(schema.checkouts).where(eq(schema.checkouts.id, pay.checkoutId)).for("update");
    const orders = await tx.select().from(O).where(eq(O.checkoutId, c.id));
    const hiring = orders.flatMap((o) => o.designerId ?? []), [gone] = await tx.select({ name: schema.designers.displayName }).from(schema.designers).where(and(inArray(schema.designers.id, hiring), ne(schema.designers.status, "active")));
    if (gone) await shutCheckout(tx, c.id, `${gone.name} can no longer take work here.`);
    if (gone || c.status !== "open") {
      // Money arrived for something that can no longer be bought. Send it straight back rather than keep it.
      for (const o of orders) await requestRefundRow(tx, o, pay.id, { amountCents: o.totalCents, reason: gone ? "Paid after the designer had stopped working here" : "Paid after the checkout had closed", by: "system", approved: true });
      return "late" as const;
    }
    await tx.update(schema.checkouts).set({ status: "paid" }).where(eq(schema.checkouts.id, c.id));
    for (const o of orders) {
      if (o.kind === "print") {
        await tx.update(schema.quotes).set({ status: "ordered", askEmail: null }).where(eq(schema.quotes.id, o.quoteId!));
        await move(tx, o, "finding_maker", { actor: "system", message: "Payment received." }, { placedAt: new Date() });
        await askAround(tx, o);
      } else {
        await move(tx, o, "in_progress", { actor: "system", message: "Payment received. Your designer can start." }, { placedAt: new Date() });
        await openProject(tx, o.projectId!);
        const [d] = await tx.select().from(schema.designers).where(eq(schema.designers.id, o.designerId!));
        const who = await userEmail(tx, d.userId);
        await notify(tx, d.userId, { title: `You are hired: ${o.title}`, body: "The customer has paid. You can start.", href: `/designer/projects/${o.code}` });
        await sendEmail(tx, { kind: "quote-accepted", to: who.email, orderId: o.id, dedupeKey: `quote-accepted:${o.id}`, subject: `You are hired: ${o.title}`, body: [`${o.customerName.split(" ")[0]} accepted your quote and has paid. You can start work.`, [["You earn", money(o.totalCents - o.platformFeeCents)]], "You are paid after the customer approves your files."], action: { label: "Open the project", url: site(`/designer/projects/${o.code}`) } });
      }
    }
    // Prints in one parcel are one job for one maker, and one link opens them all.
    const first = orders[0], jobs = [...Map.groupBy(orders, (o) => o.parcelId ?? o.id).values()], prints = jobs.filter(([o]) => o.kind === "print").length;
    const [q] = first.quoteId ? await tx.select({ designId: schema.quotes.designId, projectId: schema.quotes.projectId }).from(schema.quotes).where(eq(schema.quotes.id, first.quoteId)) : [];
    step = () => track(c.visitorId, "paid", q ? journeyOf(q) : "brief", first.quoteId);
    await sendEmail(tx, {
      kind: "order-paid", to: c.email, orderId: first.id, dedupeKey: `order-paid:${c.id}`, subject: `We have your order${orders.length > 1 ? "s" : ""}`,
      body: [
        `Thanks, ${c.name.split(" ")[0]}. ${prints > 1 ? "We have asked the makers to accept your prints, and will email you as each one does." : prints ? "We have asked the maker to accept the job and will email you as soon as they do." : "Your designer has been told and can start."}`,
        [...orders.map((o) => [`${o.title} (${o.code})`, money(o.totalCents)] as [string, string]), ["Total paid", money(c.totalCents)]],
        ...jobs.slice(1).map((job) => `${titles(job)}: ${orderLink(job[0])}`),
        ...(pay.provider === "simulated" ? ["This is a simulated payment on a test site. No money was taken."] : []),
      ],
      action: { label: jobs.length > 1 ? `See ${titles(jobs[0])}` : "See your order", url: orderLink(first) },
    });
    return "paid" as const;
  });
  await (step as (() => Promise<void>) | null)?.();
  return outcome;
}

/**
 * Asks the payment company itself whether a page was paid. Its message normally says so first. This is for when that
 * message is late, lost, or was sent to the wrong address, because the customer's money has left them either way.
 */
export async function askIfPaid(checkoutId: string): Promise<"paid" | "open"> {
  const [pay] = await db.select().from(P).where(and(eq(P.checkoutId, checkoutId), eq(P.status, "pending")));
  const driver = payments();
  if (!pay?.sessionId || driver?.name !== pay.provider) return "open";
  const paid = await driver.paidOn(pay.sessionId);
  if (!paid) return "open";
  await recordPaid({ sessionId: pay.sessionId, ...paid });
  return "paid";
}

/** Closes the brief to everyone who was not hired, and starts the clock on delivery. */
async function openProject(tx: Conn, projectId: string): Promise<void> {
  const { projects: Proj, proposals: Prop, designRequests: Req, designers: De } = schema;
  const [row] = await tx.select({ proj: Proj, prop: Prop, state: De.state }).from(Proj).innerJoin(Prop, eq(Prop.id, Proj.proposalId)).innerJoin(De, eq(De.id, Proj.designerId)).where(eq(Proj.id, projectId));
  // Counted from the day it is where they work. Until ten in the morning in Sydney it is still yesterday in UTC.
  const dueOn = addDays(localClock(new Date(), row.state).day, row.prop.deliveryDays);
  await tx.update(Proj).set({ stage: "in_progress", dueOn }).where(eq(Proj.id, projectId));
  await tx.update(Req).set({ status: "hired" }).where(eq(Req.id, row.proj.requestId));
  await tx.update(Prop).set({ status: "declined" }).where(and(eq(Prop.requestId, row.proj.requestId), eq(Prop.status, "submitted")));
}

/* ------------------------------------------------------------------ refunds */

async function requestRefundRow(tx: Conn, o: Order, paymentId: string, i: { amountCents: number; reason: string; by: "customer" | "staff" | "system"; approved: boolean; decidedBy?: string }): Promise<string> {
  const [r] = await tx.insert(R).values({ orderId: o.id, paymentId, amountCents: i.amountCents, reason: i.reason, requestedBy: i.by, status: i.approved ? "approved" : "requested", decidedBy: i.decidedBy }).onConflictDoNothing().returning({ id: R.id });
  if (!r) throw new Refused("There is already a refund in progress for this order.", 409);
  if (i.approved) await queueRefund(tx, r.id);
  return r.id;
}

export async function paidPayment(tx: Conn, o: Order) {
  const [p] = await tx.select().from(P).where(and(eq(P.checkoutId, o.checkoutId), inArray(P.status, ["succeeded", "partially_refunded", "refunded"])));
  if (!p) throw new Refused("This order has not been paid, so there is nothing to refund.", 409);
  return p;
}

export async function refundedSoFar(tx: Conn, orderId: string): Promise<number> {
  const [r] = await tx.select({ n: sql<number>`coalesce(sum(${R.amountCents}), 0)` }).from(R).where(and(eq(R.orderId, orderId), eq(R.status, "succeeded")));
  return Number(r.n);
}

/** Opens a refund. `approved` ones go to the payment company straight away; the rest wait for staff. */
export async function openRefund(tx: Conn, o: Order, i: { amountCents: number; reason: string; by: "customer" | "staff" | "system"; approved: boolean; decidedBy?: string }): Promise<string> {
  const left = o.totalCents - (await refundedSoFar(tx, o.id));
  if (i.amountCents < 1 || i.amountCents > left) throw new Refused(left > 0 ? `You can refund up to ${money(left)} on this order.` : "This order has already been refunded in full.", 409);
  return requestRefundRow(tx, o, (await paidPayment(tx, o)).id, i);
}

/** The payment company an order was paid through. Test payments must never reach the real one, or the other way round. */
function driverFor(provider: PaymentDriver["name"]): PaymentDriver {
  const driver = payments();
  if (driver?.name !== provider) throw new Error(`This was paid through ${provider}, which is not switched on.`);
  return driver;
}

/** Job: ask the payment company to send the money back. */
export async function runRefund(refundId: string): Promise<void> {
  const [r] = await db.select().from(R).where(eq(R.id, refundId));
  if (!r || !["approved", "processing"].includes(r.status) || r.providerRefundId) return;
  const [p] = await db.select().from(P).where(eq(P.id, r.paymentId));
  try {
    const sent = await driverFor(p.provider).refund({ id: r.id, tries: r.tries, paymentIntentId: p.paymentIntentId!, amountCents: r.amountCents });
    // Stripe's message about it can get here before its answer does, and has then done all of this.
    await db.update(R).set({ providerRefundId: sent.id, status: "processing" }).where(and(eq(R.id, r.id), isNull(R.providerRefundId)));
    if (sent.status !== "processing") await settleRefund({ id: sent.id }, sent.status);
  } catch (e) {
    if (!(e instanceof Declined)) throw e;
    // They have looked at it and said no. Asking again would only keep the customer waiting, so a person decides.
    await refundStopped(r.id, e.message, true);
  }
}

/** A refund that never left: Stripe refused it, or gave no clear answer however often we asked. Staff send it again or settle it another way. */
export async function refundStopped(refundId: string, error: string, refused = false): Promise<void> {
  await db.transaction(async (tx) => {
    const [about] = await tx.select({ orderId: R.orderId }).from(R).where(eq(R.id, refundId));
    if (!about) return;
    const o = await lockOrder(tx, about.orderId);
    // Without a refusal it may have gone through after all, so the next try has to look like the same request.
    const [r] = await tx.update(R).set({ status: "failed", error, ...(refused && { tries: sql`${R.tries} + 1` }) }).where(and(eq(R.id, refundId), inArray(R.status, ["approved", "processing"]), isNull(R.providerRefundId))).returning();
    if (r) await refundFailed(tx, r, o, error);
  });
}

async function refundFailed(tx: Conn, r: Refund, o: Order, error: string): Promise<void> {
  await logEvent(tx, o.id, { actor: "system", message: `${money(r.amountCents)} could not be refunded to your card. Our team has been told and will sort it out.` });
  await tellStaff(tx, {
    kind: "staff-refund", orderId: o.id, dedupeKey: `staff-refund:${r.id}:${r.updatedAt.getTime()}`, subject: `A refund of ${money(r.amountCents)} did not go through`,
    body: [`${o.customerName} does not have this money back for ${o.title}.`, `Stripe’s reason: ${error.replaceAll("_", " ")}`, "Open the order to send it again, or to record how else they got it."], action: { label: "Open the order", url: site(`/admin/orders/${o.code}`) },
  });
}

/**
 * Records how a refund ended, from the API's answer or a later message. `ours` is our own note on it, for when the
 * message is the first we hear of it. A refund that arrived can still come back up to a month later.
 */
export async function settleRefund(at: { id: string; ours?: string }, status: "succeeded" | "failed", error?: string): Promise<void> {
  const [mine, tries] = (at.ours ?? "").split(":");
  const unheard = isUuid(mine) ? and(eq(R.id, mine), eq(R.tries, Number(tries) || 0), isNull(R.providerRefundId), inArray(R.status, ["approved", "processing", "failed"])) : undefined;
  const which = unheard ? or(eq(R.providerRefundId, at.id), unheard) : eq(R.providerRefundId, at.id);
  await db.transaction(async (tx) => {
    const [about] = await tx.select({ orderId: R.orderId }).from(R).where(which);
    if (!about) return;
    const o = await lockOrder(tx, about.orderId);
    const [r] = await tx.select().from(R).where(which).for("update");
    if (!r || r.status === status) return;
    // Once Stripe says one has failed, that is the end of it. An older message, that it had arrived, can still turn up after that.
    if (status === "succeeded" && r.status === "failed" && r.providerRefundId === at.id) return;
    if (status === "succeeded") return refundArrived(tx, { ...r, providerRefundId: at.id }, o);
    const why = error ?? "no reason given";
    const [failed] = await tx.update(R).set({ status, error: why, providerRefundId: at.id, tries: r.tries + 1 }).where(eq(R.id, r.id)).returning();
    if (r.status === "succeeded") {
      // It was on their statement and has been taken off again. Closed cards do this.
      await tx.update(P).set({ refundedCents: sql`${P.refundedCents} - ${r.amountCents}`, status: sql`case when ${P.refundedCents} = ${r.amountCents} then 'succeeded' else 'partially_refunded' end::payment_status` }).where(eq(P.id, r.paymentId));
      await sendEmail(tx, {
        kind: "refund-bounced", to: o.email, orderId: o.id, dedupeKey: `refund-bounced:${r.id}:${r.tries}`, subject: `Your refund of ${money(r.amountCents)} came back to us`,
        body: [`We refunded you for ${o.title}, but your bank could not put it on your card and sent it back. This can happen when a card has been closed or replaced.`, `We still owe you ${money(r.amountCents)}. ${env().SUPPORT_EMAIL ? "Reply to this email and tell us how you would like to get it." : "Our team has been told and will sort it out with you."}`],
        action: { label: "See your order", url: orderLink(o) },
      });
    }
    await refundFailed(tx, failed, o, why);
  });
}

/** A refund the customer is still owed after it failed, with its order locked. */
async function owedRefund(tx: Conn, refundId: string): Promise<{ o: Order; r: Refund }> {
  const [about] = await tx.select({ orderId: R.orderId }).from(R).where(eq(R.id, refundId));
  if (!about) throw new Refused("We could not find that refund.", 404);
  const o = await lockOrder(tx, about.orderId);
  const [r] = await tx.select().from(R).where(and(eq(R.id, refundId), refundOwed("refunds"))).for("update");
  if (!r) throw new Refused("This refund has already been dealt with.", 409);
  return { o, r };
}

/** Tries the same refund again. If the last try did go through without us hearing, this finds it instead of paying twice. */
export async function sendRefundAgain(tx: Conn, refundId: string, staffId: string): Promise<Order> {
  const { o, r } = await owedRefund(tx, refundId);
  const [other] = await tx.select({ id: R.id }).from(R).where(and(eq(R.orderId, o.id), inArray(R.status, ["requested", "approved", "processing"])));
  if (other) throw new Refused("Another refund on this order is still open. Finish that one first.", 409);
  await tx.update(R).set({ status: "approved", error: null, providerRefundId: null }).where(eq(R.id, r.id));
  await queueRefund(tx, r.id);
  await logEvent(tx, o.id, { actor: "staff", userId: staffId, message: `Our team is sending your refund of ${money(r.amountCents)} again.` });
  return o;
}

/** Staff got the money to the customer some other way, so the refund that failed is done after all. */
export async function settleByHand(tx: Conn, refundId: string, staffId: string, how: string): Promise<Order> {
  const { o, r } = await owedRefund(tx, refundId);
  // Without Stripe's number, a repeat of its message about the failure no longer finds this.
  await refundArrived(tx, { ...r, providerRefundId: null, decisionNote: how }, o, { staffId, how });
  return o;
}

/** The customer has their money. Everything that follows from that, once. */
async function refundArrived(tx: Conn, r: Refund, order: Order, byHand?: { staffId: string; how: string }): Promise<void> {
  await tx.update(R).set({ status: "succeeded", error: null, providerRefundId: r.providerRefundId, decisionNote: r.decisionNote }).where(eq(R.id, r.id));
  let o = order;
  const [p] = await tx.update(P).set({ refundedCents: sql`${P.refundedCents} + ${r.amountCents}`, status: sql`case when ${P.refundedCents} + ${r.amountCents} >= ${P.amountCents} then 'refunded' else 'partially_refunded' end::payment_status` }).where(eq(P.id, r.paymentId)).returning();
  const full = (await refundedSoFar(tx, o.id)) >= o.totalCents, closed = o.status === "refunded";
  const said = byHand ? { actor: "staff" as const, userId: byHand.staffId, message: `${money(r.amountCents)} returned to you. ${byHand.how}` } : { actor: "system" as const, message: `${money(r.amountCents)} refunded to your card.` };
  // One that was paid too late never became an order. It stays closed, because by now there may be a real one for the same thing.
  const bought = !!o.placedAt;
  if (full && !closed && bought) o = await move(tx, o, "refunded", said);
  else {
    await logEvent(tx, o.id, said);
    await resume(tx, o);
  }
  if (full && bought && o.kind === "design") await tx.update(schema.projects).set({ stage: "cancelled" }).where(and(eq(schema.projects.id, o.projectId!), inArray(schema.projects.stage, ["in_progress", "delivered", "changes_requested"])));
  await clawBack(tx, o, `refund:${r.id}`);
  if (!closed) await tellProvider(tx, o, full, `refund:${r.id}`);
  await notify(tx, o.userId, { title: `${money(r.amountCents)} refunded for ${o.title}`, href: `/orders/${o.code}` });
  await sendEmail(tx, {
    kind: "refund-paid", to: o.email, orderId: o.id, dedupeKey: `refund-paid:${r.id}:${r.tries}`, subject: `We have refunded ${money(r.amountCents)}`,
    body: [byHand ? `This is your refund for ${o.title}. ${byHand.how}` : `Your refund for ${o.title} has been sent to the card you paid with. Banks usually take 5 to 10 business days to show it.`, ...(o.placedAt ? [] : ["Your payment arrived too late to place the order, so you have not bought anything."]), ...(p.provider === "simulated" ? ["This is a simulated refund on a test site. No money moved."] : [])],
    action: { label: "See your order", url: orderLink(o) },
  });
}

/** After a refund or a lost dispute, brings what the provider should have down to their share of what is left. A job then takes back what they were sent too much. */
export async function clawBack(tx: Conn, o: Order, because: string): Promise<void> {
  const [t] = await tx.select().from(T).where(eq(T.orderId, o.id)).for("update");
  if (!t || t.status === "reversed") return;
  const now = split(o, await refundedSoFar(tx, o.id));
  // Never back up again. Their pay does not grow because a customer's refund bounced.
  if (now.providerCents >= t.amountCents) return;
  await tx.update(T).set({ amountCents: now.providerCents, commissionCents: now.commissionCents, ...(!now.providerCents && { status: "reversed" as const, blockedReason: null }) }).where(eq(T.id, t.id));
  // Stripe is asked afterwards, in a job. If it says no, the customer's refund is still on record.
  await queuePay(tx, o.id, because);
}

/** Whoever did the work hears what a refund or a lost dispute means for their pay. Someone who already lost the job was told then. */
export async function tellProvider(tx: Conn, o: Order, full: boolean, key: string): Promise<void> {
  const { makers: M, designers: De, assignments: A } = schema;
  // Paid too late, so nobody was ever told they had the work.
  if (!o.placedAt) return;
  const [who] = o.kind === "design"
    ? await tx.select({ userId: De.userId }).from(De).where(eq(De.id, o.designerId!))
    : await tx.select({ userId: M.userId }).from(A).innerJoin(M, eq(M.id, A.makerId)).where(and(eq(A.orderId, o.id), inArray(A.status, ["accepted", "fulfilled"])));
  if (!who) return;
  const body = full ? "The customer got all their money back, so you will not be paid for this one." : `The customer got part of their money back. Your share is now ${money(split(o, await refundedSoFar(tx, o.id)).providerCents)}.`;
  const title = full ? `${o.title} was refunded` : `Part of ${o.title} was refunded`, href = o.kind === "print" ? `/maker/jobs/${o.code}` : `/designer/projects/${o.code}`;
  // A refund that bounced and was sent again arrives twice. They hear about it once.
  const news = await sendEmail(tx, { kind: "provider-refunded", to: (await userEmail(tx, who.userId)).email, orderId: o.id, dedupeKey: `provider-refunded:${key}`, subject: title, body: [body, ...(env().SUPPORT_EMAIL ? ["If you think this is wrong, reply to this email."] : [])], action: { label: "See the job", url: site(href) } });
  if (news) await notify(tx, who.userId, { title, body, href });
}

/* ---------------------------------------------------------------- transfers */

/** The order is finished, so the maker or designer is owed their share. */
export async function oweProvider(tx: Conn, o: Order): Promise<void> {
  const [who] = o.kind === "print"
    ? await tx.select({ userId: schema.makers.userId }).from(schema.makers).where(eq(schema.makers.id, o.makerId!))
    : await tx.select({ userId: schema.designers.userId }).from(schema.designers).where(eq(schema.designers.id, o.designerId!));
  const p = await paidPayment(tx, o);
  const { providerCents, commissionCents } = split(o, await refundedSoFar(tx, o.id));
  await tx.insert(T).values({ orderId: o.id, payeeUserId: who.userId, amountCents: providerCents, commissionCents, provider: p.provider }).onConflictDoNothing();
  await queuePay(tx, o.id);
}

/**
 * Job: brings what a provider has been sent in line with what they are owed. Sends their money once, when nothing is in
 * dispute, and takes back whatever a refund has since made too much.
 */
export async function runTransfer(orderId: string): Promise<void> {
  let [t] = await db.select().from(T).where(eq(T.orderId, orderId));
  if (t && !t.providerTransferId) t = await onRecord(t, send);
  if (t?.providerTransferId && t.sentCents > t.amountCents) await onRecord(t, takeBack);
}

/** Runs one step with the payment company and writes down what went wrong, so staff can see it while the job keeps trying. */
async function onRecord<X>(t: Transfer, step: (t: Transfer) => Promise<X>): Promise<X> {
  try {
    return await step(t);
  } catch (e) {
    const refused = e instanceof Declined, error = refused ? e.message : describeError(e);
    await db.transaction(async (tx) => {
      await tx.update(T).set({ error, ...(refused && { tries: sql`${T.tries} + 1` }) }).where(eq(T.id, t.id));
      await tx.update(T).set({ status: "failed", blockedReason: "We could not send this yet. Our team has been told, and we keep trying." }).where(unsent(t));
      if (!refused) return;
      const [[o], who] = await Promise.all([tx.select().from(O).where(eq(O.id, t.orderId)), userEmail(tx, t.payeeUserId)]);
      const page = { action: { label: "See it on the money page", url: site("/admin/money#owed") }, orderId: o.id };
      await tellStaff(tx, t.providerTransferId
        ? { ...page, kind: "staff-payment", dedupeKey: `staff-take-back:${t.id}`, subject: `We could not take back ${money(t.sentCents - t.amountCents)} from ${who.name}`, body: [`The customer was refunded for ${o.title}, so ${who.name} has more than their share.`, `Stripe’s reason: ${error}`, "We try again every hour."] }
        : { ...page, kind: "staff-payment", dedupeKey: `staff-payment:${t.id}`, subject: `We could not pay ${who.name} ${money(t.amountCents)}`, body: [`They finished ${o.title} and we owe them this money.`, `Stripe’s reason: ${error}`, "We try again every hour. If the balance is too low, make sure Stripe does not send it to your bank by itself."] });
    });
    throw e;
  }
}
/** Still owed and not sent, as far as we know. */
const unsent = (t: Transfer) => and(eq(T.id, t.id), gt(T.amountCents, 0), isNull(T.providerTransferId));

async function send(t: Transfer): Promise<Transfer> {
  const [o] = await db.select().from(O).where(eq(O.id, t.orderId));
  const p = await paidPayment(db, o), driver = driverFor(p.provider), page = o.kind === "print" ? "/maker/payouts" : "/designer/payouts";
  // An earlier try may have gone through without us hearing back. Then there is nothing left to decide.
  const before = await driver.findTransfer({ id: t.id, group: o.checkoutId });
  if (before) return recordSent(t, o, before, page);
  if (!t.amountCents) return t;
  const hold = (blockedReason: string, tell: boolean) => db.transaction(async (tx) => {
    const [held] = await tx.update(T).set({ status: "blocked", blockedReason, error: null }).where(unsent(t)).returning();
    if (held && tell) {
      const who = await userEmail(tx, t.payeeUserId);
      await notify(tx, t.payeeUserId, { title: `Set up payouts to receive ${money(t.amountCents)}`, href: page });
      await sendEmail(tx, { kind: "payout-blocked", to: who.email, orderId: o.id, dedupeKey: `payout-blocked:${t.id}`, subject: `Set up payouts to receive ${money(t.amountCents)}`, body: [`You finished ${o.title}, and ${money(t.amountCents)} is ready for you. We need your payout details before we can send it.`], action: { label: "Set up payouts", url: site(page) } });
    }
    return held ?? t;
  });
  const [acct] = await db.select().from(PA).where(eq(PA.userId, t.payeeUserId));
  if (await hasOpenProblem(db, o.id)) return hold("There is an open refund or dispute on this order.", false);
  if (!acct?.transfersActive || acct.provider !== p.provider) return hold("Payout details are not finished.", true);
  if (!p.chargeId) throw new Error("Stripe has not told us which charge paid for this order.");
  return recordSent(t, o, await driver.transfer({ id: t.id, tries: t.tries, accountId: acct.providerAccountId, amountCents: t.amountCents, chargeId: p.chargeId, group: o.checkoutId }), page);
}

/** The money has left us. Writes that down and tells them, once. */
async function recordSent(t: Transfer, o: Order, sent: { id: string; sentCents: number }, page: string): Promise<Transfer> {
  return db.transaction(async (tx) => {
    // A refund can settle while the money is on its way, so what they are owed is read again.
    const [now] = await tx.select().from(T).where(eq(T.id, t.id)).for("update");
    if (now.providerTransferId) return now;
    const [done] = await tx.update(T).set({ status: now.amountCents ? "paid" : "reversed", providerTransferId: sent.id, sentCents: sent.sentCents, blockedReason: null, error: null, paidAt: new Date() }).where(eq(T.id, t.id)).returning();
    if (!done.amountCents) return done;
    if (o.kind === "design") await tx.update(schema.projects).set({ stage: "settled" }).where(and(eq(schema.projects.id, o.projectId!), eq(schema.projects.stage, "approved")));
    const who = await userEmail(tx, t.payeeUserId);
    await notify(tx, t.payeeUserId, { title: `${money(done.amountCents)} is on its way to you`, body: o.title, href: page });
    await sendEmail(tx, { kind: "payout-sent", to: who.email, orderId: o.id, dedupeKey: `payout-sent:${t.id}`, subject: `You have been paid ${money(done.amountCents)}`, body: [`Your earnings from ${o.title} are now in your payout balance and will go to your bank on your normal payout schedule.`, ...(done.provider === "simulated" ? ["This is a simulated payout on a test site. No money moved."] : [])], action: { label: "See your payouts", url: site(page) } });
    return done;
  });
}

async function takeBack(t: Transfer): Promise<void> {
  const left = await driverFor(t.provider).takeBack({ transferId: t.providerTransferId!, tries: t.tries, leaveCents: t.amountCents });
  // It only ever goes down, so an answer that comes in late cannot undo a newer one.
  await db.update(T).set({ sentCents: sql`least(${T.sentCents}, ${left})`, error: null }).where(eq(T.id, t.id));
}

/** Everything finished: pay the provider and ask for a review. */
export async function finishOrder(tx: Conn, o: Order, by: { actor: "customer" | "system" | "staff"; userId?: string | null; message: string }): Promise<Order> {
  const done = await move(tx, o, "completed", by, { completedAt: new Date(), deliveredAt: o.deliveredAt ?? new Date() });
  if (o.kind === "print") await tx.update(schema.assignments).set({ status: "fulfilled" }).where(and(eq(schema.assignments.orderId, o.id), eq(schema.assignments.status, "accepted")));
  await oweProvider(tx, done);
  await sendEmail(tx, { kind: "review-invite", to: o.email, orderId: o.id, dedupeKey: `review-invite:${o.id}`, subject: `How did ${o.title} turn out?`, body: ["A short, honest review helps the next person choose, and helps good makers and designers get found."], action: { label: "Write a review", url: orderLink(o) } });
  return done;
}

/** Job: nobody confirmed, enough time has passed, and nothing is wrong. */
export async function autoComplete(orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    let o = await lockOrder(tx, orderId);
    // A newer delivery, or a settled problem, books its own later day. An older timer must not cut that short.
    if (!["dispatched", "delivered"].includes(o.status) || speakUpBy(o) > new Date() || (await hasOpenProblem(tx, orderId))) return;
    if (o.status === "dispatched") o = await move(tx, o, "delivered", { actor: "system", message: "The delivery window has passed, so we have marked this as delivered." }, { deliveredAt: new Date() });
    await finishOrder(tx, o, { actor: "system", message: o.kind === "design" ? `Nobody asked for changes within ${POLICY.designReviewDays} days, so the design counts as approved.` : "No problems were reported, so this order is finished." });
    if (o.kind === "design") {
      // Silence counts as approval of the newest printable file.
      const sent = await tx.select({ id: schema.files.id, name: schema.files.filename }).from(schema.projectDeliveries).innerJoin(schema.files, eq(schema.files.id, schema.projectDeliveries.fileId)).where(eq(schema.projectDeliveries.projectId, o.projectId!)).orderBy(desc(schema.projectDeliveries.version));
      await tx.update(schema.projects).set({ stage: "approved", approvedAt: new Date(), approvedFileId: sent.find((f) => formatFromName(f.name))?.id }).where(and(eq(schema.projects.id, o.projectId!), eq(schema.projects.stage, "delivered")));
    }
  });
}

/* ----------------------------------------------------------- payout accounts */

export async function startPayoutSetup(user: { id: string; email: string; name: string }, page: string): Promise<string> {
  const driver = payments();
  if (!driver) throw new Refused("Payouts are not connected on this site yet. You can finish the rest of your setup and come back.", 503);
  let [acct] = await db.select().from(PA).where(eq(PA.userId, user.id));
  if (!acct || acct.provider !== driver.name) {
    const { accountId } = await driver.createAccount({ userId: user.id, email: user.email, name: user.name });
    [acct] = await db.insert(PA).values({ userId: user.id, provider: driver.name, providerAccountId: accountId })
      .onConflictDoUpdate({ target: PA.userId, set: { provider: driver.name, providerAccountId: accountId, transfersActive: false, payoutsActive: false } }).returning();
  }
  const returnUrl = site(`${page}?back=1`);
  if (acct.transfersActive) return driver.dashboardUrl({ accountId: acct.providerAccountId, returnUrl });
  return driver.onboardingUrl({ accountId: acct.providerAccountId, returnUrl, refreshUrl: site(`${page}?again=1`) });
}

/** Someone just came back from Stripe. Ask where they are up to instead of waiting for the webhook. */
export async function freshAccount(userId: string): Promise<void> {
  const [acct] = await db.select().from(PA).where(eq(PA.userId, userId));
  if (acct && !acct.transfersActive) await syncPayoutAccount(acct.providerAccountId).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "payout account check failed", error: describeError(e) })));
}

/** Reads the account's real state. Finishing setup releases anything that was waiting. */
export async function syncPayoutAccount(providerAccountId: string): Promise<void> {
  const [acct] = await db.select().from(PA).where(eq(PA.providerAccountId, providerAccountId));
  const driver = payments();
  if (!acct || !driver || driver.name !== acct.provider) return;
  const s = await driver.accountStatus(providerAccountId);
  await db.transaction(async (tx) => {
    await tx.update(PA).set(s).where(eq(PA.id, acct.id));
    if (!s.transfersActive) return;
    for (const t of await tx.select().from(T).where(and(eq(T.payeeUserId, acct.userId), inArray(T.status, acct.transfersActive ? ["blocked", "failed"] : ["pending", "blocked", "failed"])))) await payNow(tx, t.orderId);
  });
}
