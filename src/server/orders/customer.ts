import { and, eq, inArray, ne } from "drizzle-orm";
import { money } from "../../lib/format";
import { db, schema, type Tx, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import { queueRefund } from "../payments/queue";
import { finishOrder, openRefund, refundedSoFar } from "../payments/service";
import { canPartRefund, refundOwed } from "../payments/split";
import { hasOpenProblem, liveAssignment, lockOrder, logEvent, lookAtWaiting, move, O, orderLink, site, userEmail, type Order } from "./core";
import { resume } from "./finish";
import { askAround, comesBack, jobOf, leaveParcel, searchAgain, titles } from "./parcel";
import { canMove, CUSTOMER_CAN_CANCEL } from "./state";
import { whyStuck } from "./stuck";

type By = { userId: string | null };

/** Tells whoever was working on it that the order has gone. */
async function releaseMaker(tx: Tx, o: Order, why: string): Promise<void> {
  const a = await liveAssignment(tx, o.id);
  if (!a) return;
  await tx.update(schema.assignments).set({ status: "withdrawn", respondedAt: new Date() }).where(eq(schema.assignments.id, a.id));
  await lookAtWaiting(tx);
  const [m] = await tx.select().from(schema.makers).where(eq(schema.makers.id, a.makerId));
  const who = await userEmail(tx, m.userId), As = schema.assignments;
  // "Cancelled" must not sound like all of it when they are holding more from the same customer.
  const still = await tx.select({ title: O.title }).from(As).innerJoin(O, eq(O.id, As.orderId)).where(and(eq(O.checkoutId, o.checkoutId), ne(O.id, o.id), eq(As.makerId, a.makerId), inArray(As.status, ["offered", "accepted"]), inArray(O.status, ["finding_maker", "accepted", "printing"]))).orderBy(O.id);
  const rest = still.length ? `Their order for ${titles(still)} is still going ahead.` : "";
  await notify(tx, m.userId, { title: `${o.title} was cancelled`, body: rest || "You do not need to do anything.", href: `/maker/jobs/${o.code}` });
  await sendEmail(tx, { kind: "maker-order-withdrawn", to: who.email, orderId: o.id, dedupeKey: `maker-order-withdrawn:${a.id}`, subject: `${o.title} was cancelled`, body: [why, ...(rest ? [rest] : [])], action: { label: "See your jobs", url: site("/maker") } });
}

/** Free until printing starts, with everything refunded. Other prints in the parcel carry on, and keep the postage. */
export async function cancelOrder(orderId: string, by: By): Promise<void> {
  await db.transaction(async (tx) => {
    let o = await lockOrder(tx, orderId);
    if (!CUSTOMER_CAN_CANCEL.includes(o.status)) throw new Refused(o.status === "printing" ? "Printing has started, so this can no longer be cancelled here. If something is wrong, report a problem and our team will help." : "This order can no longer be cancelled.", 409);
    o = await leaveParcel(tx, o, { actor: "customer", userId: by.userId });
    await releaseMaker(tx, o, "The customer cancelled this order before printing started. Please do not print it.");
    const next = await move(tx, o, "cancelled", { actor: "customer", userId: by.userId, message: `You cancelled this order. ${money(o.totalCents)} is being refunded.` });
    await openRefund(tx, next, { amountCents: o.totalCents, reason: "Cancelled before printing", by: "customer", approved: true });
    await sendEmail(tx, { kind: "order-cancelled", to: o.email, orderId, dedupeKey: `order-cancelled:${orderId}`, subject: `${o.title} is cancelled`, body: [`We are refunding ${money(o.totalCents)} to the card you paid with.`], action: { label: "See your order", url: orderLink(o) } });
  });
}

/** Others would cost more, and the customer would rather wait. We look again straight away, because days may have gone by since we last did. */
export async function keepWaiting(orderId: string, by: By): Promise<void> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId), stuck = await whyStuck(tx, o);
    if (stuck && "maker" in stuck) throw new Refused(`This price was worked out by hand, so only ${stuck.maker} can print it. There is nobody to wait for.`, 409);
    for (const x of await jobOf(tx, o)) await move(tx, x, "waitlisted", { actor: "customer", userId: by.userId, message: "You chose to wait for a maker at your price." });
    await askAround(tx, o);
  });
}

/** The maker whose price it was has not taken it, and the customer would rather ask them again than have their money back. */
export async function askMakerAgain(orderId: string, by: By): Promise<void> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId), stuck = await whyStuck(tx, o);
    if (stuck?.why === "theirs") throw new Refused(`${stuck.maker} said no to this, so asking again would not help. Cancel it for a full refund, then ask other makers for a price.`, 409);
    if (stuck?.why !== "slow") throw new Refused("This order just changed. Refresh and try again.", 409);
    await searchAgain(tx, [o], { actor: "customer", userId: by.userId, message: `You asked ${stuck.maker} again.` });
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

export const PROBLEMS = ["It has not arrived", "It arrived broken", "It is the wrong size or shape", "The quality is not good enough", "It is the wrong material or colour", "It hurt somebody, or could have", "Something else"] as const;
/** The law gives us two days to report an injury, so somebody has to read this at once. */
const HURT = PROBLEMS[5];
export const DESIGN_PROBLEMS = ["I have not heard from the designer", "The files do not match what we agreed", "The files do not open or print", "Something else"] as const;

/** Stops the maker being paid until staff have looked at it. */
export async function reportProblem(orderId: string, by: By, i: { problem: string; detail: string }): Promise<void> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!["printing", "ready", "dispatched", "delivered", "completed", "in_progress"].includes(o.status)) throw new Refused(CUSTOMER_CAN_CANCEL.includes(o.status) ? "You can cancel this order for a full refund instead." : "There is nothing to report on this order yet.", 409);
    // One parcel holds all of them, so if one has not arrived, none have.
    const lost = i.problem === PROBLEMS[0] && o.parcelId && o.status === "dispatched" ? await tx.select().from(O).where(and(eq(O.parcelId, o.parcelId), eq(O.status, "dispatched"), ne(O.id, o.id))).orderBy(O.id) : [];
    const about = [o];
    for (const x of lost) if (!(await hasOpenProblem(tx, x.id))) about.push(x);
    for (const x of about) {
      // Asks for whatever has not been refunded already. Staff choose the amount.
      await openRefund(tx, x, { amountCents: Math.max(1, x.totalCents - (await refundedSoFar(tx, x.id))), reason: `${i.problem}. ${i.detail}`.trim().slice(0, 2000), by: "customer", approved: false });
      await tx.insert(schema.orderEvents).values({ orderId: x.id, actor: "customer", actorUserId: by.userId, message: `You reported a problem: ${i.problem.toLowerCase()}. Our team will reply by email, and nobody is paid until this is settled.` });
    }
    await sendEmail(tx, { kind: "refund-requested", to: o.email, orderId, dedupeKey: `refund-requested:${orderId}:${Date.now()}`, subject: `We are looking into ${titles(about)}`, body: ["Thanks for telling us. A person on our team will look at this and reply by email.", [["Problem", i.problem]], ...(i.problem === HURT ? ["Stop using it, and keep it, because we may need to look at it. If somebody is hurt, get medical help first."] : []), "Photos help. You can add them in the messages on your order page."], action: { label: "Add photos or details", url: orderLink(o) } });
    const inbox = env().SUPPORT_EMAIL;
    if (inbox && i.problem === HURT) await sendEmail(tx, {
      kind: "staff-safety", to: inbox, orderId, dedupeKey: `staff-safety:${orderId}:${Date.now()}`, subject: `A print may have hurt somebody: ${o.title}`,
      body: ["Read this now. If somebody died, was badly hurt or fell seriously ill, the law gives us two days from this moment to tell the ACCC, even when we are not sure that the print caused it.", "What to do is in the runbook, under “When a print hurts somebody”."], action: { label: "Read the report", url: site(`/admin/orders/${o.code}`) },
    });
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
    // One of ours failed and someone paid the same amount from the dashboard instead. That is the one it settles.
    const [failed, ...more] = await tx.select({ id: R.id }).from(R).where(and(eq(R.paymentId, p.id), eq(R.amountCents, i.amountCents), refundOwed("refunds")));
    if (failed && !more.length) {
      await tx.update(R).set({ providerRefundId: i.id, status: "processing" }).where(eq(R.id, failed.id));
      return;
    }
    const orders = await tx.select({ id: O.id }).from(O).where(eq(O.checkoutId, p.checkoutId)).orderBy(O.id);
    const fits: { o: Order; all: boolean }[] = [];
    for (const { id } of orders) {
      const o = await lockOrder(tx, id), left = comesBack(o, await jobOf(tx, o)) - (await refundedSoFar(tx, id));
      if (i.amountCents === left || (orders.length === 1 && i.amountCents < left)) fits.push({ o, all: i.amountCents === left });
    }
    if (fits.length !== 1) return;
    const [{ all }] = fits, o = all ? await leaveParcel(tx, fits[0].o, { actor: "staff" }) : fits[0].o, said = `Our team is refunding ${money(i.amountCents)}.`;
    const row = { amountCents: i.amountCents, status: "processing" as const, providerRefundId: i.id };
    // If the customer had asked, this is the answer to it.
    const answered = await tx.update(R).set({ ...row, decisionNote: said }).where(and(eq(R.orderId, o.id), eq(R.status, "requested"))).returning({ id: R.id });
    const added = answered.length ? answered : await tx.insert(R).values({ ...row, orderId: o.id, paymentId: p.id, reason: "Refunded in the Stripe dashboard", requestedBy: "staff" }).onConflictDoNothing().returning({ id: R.id });
    if (added.length && !(all && (await stopWork(tx, o, null, said)))) await logEvent(tx, o.id, { actor: "staff", message: said });
  });
}

/** Staff answer to a reported problem. */
export async function decideRefund(staffId: string, refundId: string, i: { approve: boolean; amountCents: number; note: string }, conn: Conn = db): Promise<void> {
  await conn.transaction(async (tx) => {
    const R = schema.refunds;
    const [about] = await tx.select({ orderId: R.orderId }).from(R).where(eq(R.id, refundId));
    if (!about) throw new Refused("We could not find that request.", 404);
    let o = await lockOrder(tx, about.orderId);
    const [r] = await tx.select().from(R).where(and(eq(R.id, refundId), eq(R.status, "requested")));
    if (!r) throw new Refused("This request has already been answered.", 409);
    if (i.approve) o = await leaveParcel(tx, o, { actor: "staff", userId: staffId });
    const left = o.totalCents - (await refundedSoFar(tx, o.id));
    if (i.approve && (i.amountCents < 1 || i.amountCents > left)) throw new Refused(`Choose an amount up to ${money(left)}.`);
    if (i.approve && i.amountCents < left && !canPartRefund(o)) throw new Refused("This can still move to another maker, who has to be paid in full. Refund all of it, or wait until it has been posted.", 409);
    await tx.update(R).set({ status: i.approve ? "approved" : "declined", amountCents: i.approve ? i.amountCents : r.amountCents, decidedBy: staffId, decisionNote: i.note }).where(eq(R.id, refundId));
    const said = i.approve ? `Our team approved a refund of ${money(i.amountCents)}. ${i.note}`.trim() : `Our team looked into this and did not approve a refund. ${i.note}`.trim();
    const closed = i.approve && i.amountCents === left && (await stopWork(tx, o, staffId, said));
    if (!closed) await logEvent(tx, o.id, { actor: "staff", userId: staffId, message: said });
    if (i.approve) await queueRefund(tx, refundId);
    else await resume(tx, o);
    await notify(tx, o.userId, { title: i.approve ? `Refund approved for ${o.title}` : `We looked into ${o.title}`, body: i.approve ? `We are refunding ${money(i.amountCents)}.` : "We have not approved a refund. The reason is on your order.", href: `/orders/${o.code}` });
    await sendEmail(tx, { kind: "refund-decided", to: o.email, orderId: o.id, dedupeKey: `refund-decided:${refundId}`, subject: i.approve ? `Refund approved for ${o.title}` : `About your problem with ${o.title}`, body: [i.approve ? `We are refunding ${money(i.amountCents)}.` : "We looked into this carefully and have not approved a refund.", ...(i.note ? [i.note] : [])], action: { label: "See your order", url: orderLink(o) } });
  });
}
