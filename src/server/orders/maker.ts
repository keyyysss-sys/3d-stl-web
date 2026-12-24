import { and, eq } from "drizzle-orm";
import { POLICY } from "../../config";
import { day } from "../../lib/format";
import { db, schema } from "../db";
import { arrivalWindow, dispatchDay, type State } from "../delivery/calendar";
import { notify, sendEmail } from "../email/outbox";
import { Refused } from "../errors";
import { enqueue } from "../jobs/queue";
import { findPrinters } from "../matching/query";
import { closeOffer } from "./assign";
import { lockOrder, makerForUser, move, orderForMaker, orderLink, type Order } from "./core";

const A = schema.assignments;

async function offerForUser(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], userId: string, orderId: string) {
  const maker = await makerForUser(tx, userId);
  const [a] = maker ? await tx.select().from(A).where(and(eq(A.orderId, orderId), eq(A.makerId, maker.id), eq(A.status, "offered"))).for("update") : [];
  if (!maker || !a) throw new Refused("This job is no longer waiting for your answer.", 409);
  return { maker, a };
}

/** The maker takes the job. Dates are worked out again from now, using their queue and calendar. */
export async function acceptOrder(userId: string, orderId: string): Promise<Order> {
  return db.transaction(async (tx) => {
    const { maker, a } = await offerForUser(tx, userId, orderId);
    if (a.respondBy < new Date()) throw new Refused("The time to accept this job has passed.", 409);
    const o = await lockOrder(tx, orderId);
    const [q] = await tx.select().from(schema.quotes).where(eq(schema.quotes.id, o.quoteId!));
    const [slice] = a.sliceId ? await tx.select().from(schema.slices).where(eq(schema.slices.id, a.sliceId)) : [];
    const printSeconds = slice ? slice.printSeconds! * q.quantity : o.price.printSeconds;
    const [c] = await findPrinters({ need: { size: [1, 1, 1], materialId: q.materialId, autoOrient: true }, printerId: a.printerId, ignoreCapacity: true, limit: 1 }, tx);
    const plan = dispatchDay(new Date(), { state: maker.state, workdays: maker.workdays, cutoffHour: maker.cutoffHour, handlingDays: maker.handlingDays, dailyPrintHours: maker.dailyPrintHours },
      printSeconds ? { queueHours: c?.queueHours ?? 0, printHours: printSeconds / 3600 } : { productionDays: q.timing?.productionDays ?? 5 });
    // Keep the promised date when we can still meet it.
    const late = !o.dispatchBy || plan.day > o.dispatchBy;
    const transit = o.dispatchBy && o.arriveFrom && o.arriveTo && o.shipTo ? shift(o, plan.day) : null;
    const dates = late ? { dispatchBy: plan.day, arriveFrom: o.delivery === "collect" ? plan.day : (transit?.from ?? null), arriveTo: o.delivery === "collect" ? plan.day : (transit?.to ?? null) } : {};
    await tx.update(A).set({ status: "accepted", respondedAt: new Date() }).where(eq(A.id, a.id));
    const next = await move(tx, o, "accepted", { actor: "maker", userId, message: `${maker.displayName} accepted your order.${late && o.dispatchBy ? ` It will be ${o.delivery === "ship" ? "posted" : "ready"} by ${day(plan.day)}.` : ""}` }, {
      makerId: maker.id, printerId: a.printerId, platformFeeCents: o.totalCents - a.earningsCents, price: { ...o.price, earningsCents: a.earningsCents, platformFeeCents: o.totalCents - a.earningsCents }, ...dates,
    });
    await tx.insert(schema.threads).values({ orderId: o.id, makerId: maker.id }).onConflictDoNothing();
    await notify(tx, o.userId, { title: `${maker.displayName} is printing ${o.title}`, href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: "order-accepted", to: o.email, orderId: o.id, dedupeKey: `order-accepted:${a.id}`, subject: `${maker.displayName} has accepted your order`,
      body: [`${maker.displayName} in ${maker.suburb} will print ${o.title}.`, [[o.delivery === "ship" ? "Posted by" : "Ready by", next.dispatchBy ? day(next.dispatchBy) : "To be confirmed"], ...(next.arriveTo && o.delivery === "ship" ? [["Expected by", day(next.arriveTo)] as [string, string]] : [])], "You can message them from your order page."],
      action: { label: "See your order", url: orderLink(o) },
    });
    return next;
  });
}

/** Moves the arrival window by the same carrier time that was quoted. */
function shift(o: Order, dispatch: string) {
  const days = (a: string, b: string) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000));
  const working = (n: number) => Math.max(1, Math.round((n * 5) / 7));
  return arrivalWindow(dispatch, { min: working(days(o.dispatchBy!, o.arriveFrom!)), max: working(days(o.dispatchBy!, o.arriveTo!)) }, o.shipTo!.state as State);
}

export const DECLINE_REASONS = ["Too busy right now", "Out of this material or colour", "Printer is out of action", "I do not think this will print well", "This should not be printed", "Something else"] as const;
const UNSAFE = "This should not be printed" satisfies (typeof DECLINE_REASONS)[number];

export async function declineOrder(userId: string, orderId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { maker, a } = await offerForUser(tx, userId, orderId);
    if (reason === UNSAFE) {
      // Sending it to the next maker would only repeat the question, so it waits for a person.
      await tx.insert(schema.reports).values({ orderId, reason: `${maker.displayName} says this should not be printed.`, reporterUserId: userId });
      return closeOffer(tx, a, "declined", { actor: "system", reason, message: "We are taking a closer look at this file before it is printed. You can still cancel for a full refund." });
    }
    // The customer is told it moved on. The reason is for the maker's record and for staff.
    await closeOffer(tx, a, "declined", { actor: "maker", userId, reason, message: `${maker.displayName} could not take this one, so we are asking the next nearest maker.` });
  });
}

/** A maker who already said yes has to pull out. The order goes back to the search. */
export async function giveUpOrder(userId: string, orderId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId);
    await tx.update(A).set({ status: "cancelled_by_maker", respondedAt: new Date(), reason }).where(and(eq(A.orderId, orderId), eq(A.status, "accepted")));
    await move(tx, order, "finding_maker", { actor: "maker", userId, message: `${maker.displayName} can no longer print this, so we are asking the next nearest maker. Your price stays the same.` }, { makerId: null, printerId: null });
    await enqueue(tx, "order.offer", { orderId }, { dedupeKey: `offer:${orderId}` });
  });
}

export async function startPrinting(userId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId);
    const o = await move(tx, order, "printing", { actor: "maker", userId, message: `${maker.displayName} has started printing.` });
    await notify(tx, o.userId, { title: `${o.title} is printing`, href: `/orders/${o.code}` });
    await sendEmail(tx, { kind: "order-printing", to: o.email, orderId, dedupeKey: `order-printing:${orderId}:${maker.id}`, subject: `${o.title} is printing`, body: [`${maker.displayName} has started your print.`], action: { label: "See your order", url: orderLink(o) } });
  });
}

const TRACKING: Record<string, (n: string) => string> = {
  "Australia Post": (n) => `https://auspost.com.au/mypost/track/#/details/${encodeURIComponent(n)}`,
  StarTrack: (n) => `https://startrack.com.au/track/details/${encodeURIComponent(n)}`,
};
export const CARRIERS = ["Australia Post", "StarTrack", "Sendle", "Aramex", "CouriersPlease", "Other"] as const;

export async function markPosted(userId: string, orderId: string, i: { carrier: string; trackingNumber: string | null }): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId);
    if (order.delivery !== "ship") throw new Refused("This order is being collected. Mark it as ready instead.", 409);
    const trackingUrl = i.trackingNumber ? (TRACKING[i.carrier]?.(i.trackingNumber) ?? null) : null;
    const o = await move(tx, order, "dispatched", { actor: "maker", userId, message: `Posted with ${i.carrier}${i.trackingNumber ? `, tracking ${i.trackingNumber}` : ", without tracking"}.` }, { carrier: i.carrier, trackingNumber: i.trackingNumber, trackingUrl, dispatchedAt: new Date() });
    await scheduleFinish(tx, o);
    await notify(tx, o.userId, { title: `${o.title} is on its way`, body: o.arriveTo ? `Expected by ${day(o.arriveTo)}.` : "", href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: "order-dispatched", to: o.email, orderId, dedupeKey: `order-dispatched:${orderId}`, subject: `${o.title} is on its way`,
      body: [`${maker.displayName} has posted your order.`, [["Carrier", i.carrier], ["Tracking", i.trackingNumber ?? "Not provided"], ...(o.arriveTo ? [["Expected by", day(o.arriveTo)] as [string, string]] : [])], "When it arrives, check it over and confirm on your order page. That is what releases payment to the maker."],
      action: { label: "Track and confirm", url: orderLink(o) },
    });
  });
}

export async function markReady(userId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId);
    if (order.delivery !== "collect") throw new Refused("This order needs to be posted.", 409);
    const o = await move(tx, order, "ready", { actor: "maker", userId, message: "Ready to collect. The address is on this page." });
    await notify(tx, o.userId, { title: `${o.title} is ready to collect`, href: `/orders/${o.code}` });
    await sendEmail(tx, { kind: "order-ready", to: o.email, orderId, dedupeKey: `order-ready:${orderId}`, subject: `${o.title} is ready to collect`, body: [`${maker.displayName} has finished your print. The collection address and any instructions are on your order page.`], action: { label: "Get the address", url: orderLink(o) } });
  });
}

/** For parcels handed over in person. */
export async function markHandedOver(userId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId);
    const o = await move(tx, order, "delivered", { actor: "maker", userId, message: `${maker.displayName} says this has been handed over.` }, { deliveredAt: new Date() });
    await scheduleFinish(tx, o);
    await sendEmail(tx, { kind: "order-delivered", to: o.email, orderId, dedupeKey: `order-delivered:${orderId}`, subject: `How is ${o.title}?`, body: [`${maker.displayName} has marked your order as handed over. If something is not right, tell us within ${POLICY.daysToCheck} days and they will not be paid until it is sorted out.`], action: { label: "Confirm or report a problem", url: orderLink(o) } });
  });
}

/** Books the date an order finishes by itself if the customer never comes back. */
export async function scheduleFinish(tx: Parameters<typeof enqueue>[0], o: Order): Promise<void> {
  const base = o.status === "dispatched" && o.arriveTo ? Date.parse(`${o.arriveTo}T00:00:00Z`) + POLICY.daysPastArrival * 86_400_000 : Date.now() + (o.status === "dispatched" ? 14 : POLICY.daysToCheck) * 86_400_000;
  await enqueue(tx, "order.auto-complete", { orderId: o.id }, { runAt: new Date(Math.max(base, Date.now() + POLICY.daysToCheck * 86_400_000)), dedupeKey: `finish:${o.id}:${o.status}` });
}

