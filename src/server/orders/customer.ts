import { and, eq } from "drizzle-orm";
import { money } from "../../lib/format";
import { db, schema, type Tx } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { Refused } from "../errors";
import { enqueue } from "../jobs/queue";
import { finishOrder, openRefund, refundedSoFar } from "../payments/service";
import { canPartRefund } from "../payments/split";
import { hasOpenProblem, liveAssignment, lockOrder, logEvent, move, O, orderLink, site, userEmail, type Order } from "./core";
import { resume } from "./finish";
import { canMove, CUSTOMER_CAN_CANCEL } from "./state";

type By = { userId: string | null };

/** Tells whoever was working on it that the order has gone. */
async function releaseMaker(tx: Tx, o: Order, why: string): Promise<void> {
  const a = await liveAssignment(tx, o.id);
  if (!a) return;
  await tx.update(schema.assignments).set({ status: "withdrawn", respondedAt: new Date() }).where(eq(schema.assignments.id, a.id));
  const [m] = await tx.select().from(schema.makers).where(eq(schema.makers.id, a.makerId));
  const who = await userEmail(tx, m.userId);
  await notify(tx, m.userId, { title: `${o.title} was cancelled`, body: "You do not need to do anything.", href: `/maker/jobs/${o.code}` });
  await sendEmail(tx, { kind: "maker-order-withdrawn", to: who.email, orderId: o.id, dedupeKey: `maker-order-withdrawn:${a.id}`, subject: `${o.title} was cancelled`, body: [why], action: { label: "See your jobs", url: site("/maker") } });
}

/** Free until printing starts, with everything refunded. */
export async function cancelOrder(orderId: string, by: By): Promise<void> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!CUSTOMER_CAN_CANCEL.includes(o.status)) throw new Refused(o.status === "printing" ? "Printing has started, so this can no longer be cancelled here. If something is wrong, report a problem and our team will help." : "This order can no longer be cancelled.", 409);
    await releaseMaker(tx, o, "The customer cancelled this order before printing started. Please do not print it.");
    const next = await move(tx, o, "cancelled", { actor: "customer", userId: by.userId, message: `You cancelled this order. ${money(o.totalCents)} is being refunded.` });
    await openRefund(tx, next, { amountCents: o.totalCents, reason: "Cancelled before printing", by: "customer", approved: true });
    await sendEmail(tx, { kind: "order-cancelled", to: o.email, orderId, dedupeKey: `order-cancelled:${orderId}`, subject: `${o.title} is cancelled`, body: [`We are refunding ${money(o.totalCents)} to the card you paid with.`], action: { label: "See your order", url: orderLink(o) } });
  });
}

export async function keepWaiting(orderId: string, by: By): Promise<void> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    await move(tx, o, "waitlisted", { actor: "customer", userId: by.userId, message: "You chose to wait for a maker at your price." });
    await tx.insert(schema.waitlist).values({ email: o.email, orderId, suburb: o.shipTo?.suburb, lat: o.destLat, lng: o.destLng });
  });
}

/** "It arrived and it is fine." Pays the maker. */
export async function confirmReceived(orderId: string, by: By): Promise<void> {
  await db.transaction(async (tx) => {
    let o = await lockOrder(tx, orderId);
    if (await hasOpenProblem(tx, orderId)) throw new Refused("There is an open problem on this order. Our team will finish it once that is settled.", 409);
    if (o.status === "dispatched") o = await move(tx, o, "delivered", { actor: "customer", userId: by.userId, message: "You confirmed this arrived." }, { deliveredAt: new Date() });
    await finishOrder(tx, o, { actor: "customer", userId: by.userId, message: "You confirmed everything is fine, so the maker can be paid." });
  });
}

export const PROBLEMS = ["It has not arrived", "It arrived broken", "It is the wrong size or shape", "The quality is not good enough", "It is the wrong material or colour", "Something else"] as const;
export const DESIGN_PROBLEMS = ["I have not heard from the designer", "The files do not match what we agreed", "The files do not open or print", "Something else"] as const;

/** Stops the maker being paid until staff have looked at it. */
export async function reportProblem(orderId: string, by: By, i: { problem: string; detail: string }): Promise<void> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!["printing", "ready", "dispatched", "delivered", "completed", "in_progress"].includes(o.status)) throw new Refused(CUSTOMER_CAN_CANCEL.includes(o.status) ? "You can cancel this order for a full refund instead." : "There is nothing to report on this order yet.", 409);
    // Asks for whatever has not been refunded already. Staff choose the amount.
    const asked = await openRefund(tx, o, { amountCents: Math.max(1, o.totalCents - (await refundedSoFar(tx, orderId))), reason: `${i.problem}. ${i.detail}`.trim().slice(0, 2000), by: "customer", approved: false });
    await tx.insert(schema.orderEvents).values({ orderId, actor: "customer", actorUserId: by.userId, message: `You reported a problem: ${i.problem.toLowerCase()}. Our team will reply by email, and nobody is paid until this is settled.` });
    await sendEmail(tx, { kind: "refund-requested", to: o.email, orderId, dedupeKey: `refund-requested:${asked}`, subject: `We are looking into ${o.title}`, body: ["Thanks for telling us. A person on our team will look at this and reply by email.", [["Problem", i.problem]], "Photos help. You can add them in the messages on your order page."], action: { label: "Add photos or details", url: orderLink(o) } });
  });
}

/** Everything is being refunded, so nobody should keep working on it. Says whether the order itself was closed. */
export async function stopWork(tx: Tx, o: Order, staffId: string | null, message: string): Promise<boolean> {
  if (["finding_maker", "accepted", "printing", "ready"].includes(o.status)) await releaseMaker(tx, o, "Our team cancelled this order and is refunding the customer. Please stop work on it.");
  await tx.update(schema.reports).set({ status: "actioned" }).where(and(eq(schema.reports.orderId, o.id), eq(schema.reports.status, "open")));
  if (!canMove(o.kind, o.status, "cancelled", "staff")) return false;
  await move(tx, o, "cancelled", { actor: "staff", userId: staffId ?? undefined, message });
  return true;
}

/**
 * Someone refunded in Stripe's dashboard instead of here. Puts it on the order, so nobody is paid out of money that has
 * gone. When one payment covered several orders, it only fits if the amount is what is left on exactly one of them.
 * Anything else shows on the staff money page.
 */
export async function adoptRefund(i: { id: string; paymentIntentId: string | null; amountCents: number }): Promise<void> {
  const R = schema.refunds, P = schema.payments;
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(P).where(eq(P.paymentIntentId, i.paymentIntentId ?? ""));
    if (!p || (await tx.select({ id: R.id }).from(R).where(eq(R.providerRefundId, i.id))).length) return;
    const orders = await tx.select({ id: O.id }).from(O).where(eq(O.checkoutId, p.checkoutId));
    const fits: { o: Order; all: boolean }[] = [];
    for (const { id } of orders) {
      const o = await lockOrder(tx, id), left = o.totalCents - (await refundedSoFar(tx, id));
      if (i.amountCents === left || (orders.length === 1 && i.amountCents < left)) fits.push({ o, all: i.amountCents === left });
    }
    if (fits.length !== 1) return;
    const [{ o, all }] = fits, said = `Our team is refunding ${money(i.amountCents)}.`;
    const row = { amountCents: i.amountCents, status: "processing" as const, providerRefundId: i.id };
    // If the customer had asked, this is the answer to it.
    const answered = await tx.update(R).set({ ...row, decisionNote: said }).where(and(eq(R.orderId, o.id), eq(R.status, "requested"))).returning({ id: R.id });
    const added = answered.length ? answered : await tx.insert(R).values({ ...row, orderId: o.id, paymentId: p.id, reason: "Refunded in the Stripe dashboard", requestedBy: "staff" }).onConflictDoNothing().returning({ id: R.id });
    if (added.length && !(all && (await stopWork(tx, o, null, said)))) await logEvent(tx, o.id, { actor: "staff", message: said });
  });
}

/** Staff answer to a reported problem. */
export async function decideRefund(staffId: string, refundId: string, i: { approve: boolean; amountCents: number; note: string }): Promise<void> {
  await db.transaction(async (tx) => {
    const R = schema.refunds;
    const [r] = await tx.select().from(R).where(and(eq(R.id, refundId), eq(R.status, "requested"))).for("update");
    if (!r) throw new Refused("This request has already been answered.", 409);
    const o = await lockOrder(tx, r.orderId);
    const left = o.totalCents - (await refundedSoFar(tx, o.id));
    if (i.approve && (i.amountCents < 1 || i.amountCents > left)) throw new Refused(`Choose an amount up to ${money(left)}.`);
    if (i.approve && i.amountCents < left && !canPartRefund(o)) throw new Refused("This can still move to another maker, who has to be paid in full. Refund all of it, or wait until it has been posted.", 409);
    await tx.update(R).set({ status: i.approve ? "approved" : "declined", amountCents: i.approve ? i.amountCents : r.amountCents, decidedBy: staffId, decisionNote: i.note }).where(eq(R.id, refundId));
    const said = i.approve ? `Our team approved a refund of ${money(i.amountCents)}. ${i.note}`.trim() : `Our team looked into this and did not approve a refund. ${i.note}`.trim();
    const closed = i.approve && i.amountCents === left && (await stopWork(tx, o, staffId, said));
    if (!closed) await logEvent(tx, o.id, { actor: "staff", userId: staffId, message: said });
    if (i.approve) await enqueue(tx, "payment.refund", { refundId }, { dedupeKey: `refund:${refundId}`, maxAttempts: 8 });
    else await resume(tx, o);
    await notify(tx, o.userId, { title: i.approve ? `Refund approved for ${o.title}` : `We looked into ${o.title}`, body: i.approve ? `We are refunding ${money(i.amountCents)}.` : "We have not approved a refund. The reason is on your order.", href: `/orders/${o.code}` });
    await sendEmail(tx, { kind: "refund-decided", to: o.email, orderId: o.id, dedupeKey: `refund-decided:${refundId}`, subject: i.approve ? `Refund approved for ${o.title}` : `About your problem with ${o.title}`, body: [i.approve ? `We are refunding ${money(i.amountCents)}.` : "We looked into this carefully and have not approved a refund.", ...(i.note ? [i.note] : [])], action: { label: "See your order", url: orderLink(o) } });
  });
}
