import { and, eq, inArray } from "drizzle-orm";
import { DECLINE_REASONS, POLICY } from "../../config";
import { day } from "../../lib/format";
import { db, schema, type Tx } from "../db";
import { arrivalWindow, dispatchDay, readyDay, type State } from "../delivery/calendar";
import { notify, sendEmail } from "../email/outbox";
import { Refused } from "../errors";
import { anySize, findPrinters } from "../matching/query";
import { closeOffer } from "./assign";
import { lockOrder, makerForUser, move, orderForMaker, orderLink, type Assignment, type Order } from "./core";
import { scheduleFinish } from "./finish";
import { askAround, jobOf, titles } from "./parcel";
import { andNext } from "./stuck";

const A = schema.assignments;

/** Everything this maker is being asked to take together, from any one print in it. */
async function offerForUser(tx: Tx, userId: string, orderId: string) {
  const maker = await makerForUser(tx, userId), o = maker && (await lockOrder(tx, orderId).catch(() => null));
  const job = o ? await jobOf(tx, o) : [];
  const offers = maker && job.length ? await tx.select().from(A).where(and(inArray(A.orderId, job.map((x) => x.id)), eq(A.makerId, maker.id), eq(A.status, "offered"))) : [];
  const asked = job.flatMap((x) => offers.filter((a) => a.orderId === x.id).map((a) => ({ o: x, a })));
  if (!maker || !asked.length || asked.length !== job.length) throw new Refused("This job is no longer waiting for your answer.", 409);
  return { maker, job, asked };
}

/** When the maker can have all of it done, counted from now with their queue and their calendar. */
async function planFor(tx: Tx, maker: typeof schema.makers.$inferSelect, asked: { o: Order; a: Assignment }[]): Promise<string> {
  const work: { printerId: string; queueHours: number; printSeconds: number; promised: number }[] = [];
  for (const { o, a } of asked) {
    const [q] = await tx.select().from(schema.quotes).where(eq(schema.quotes.id, o.quoteId!));
    const [slice] = a.sliceId ? await tx.select().from(schema.slices).where(eq(schema.slices.id, a.sliceId)) : [];
    const [c] = await findPrinters({ need: anySize(q.materialId), printerId: a.printerId, ignoreCapacity: true, limit: 1 }, tx);
    work.push({ printerId: a.printerId, queueHours: c?.queueHours ?? 0, printSeconds: slice ? slice.printSeconds! * q.quantity : o.price.printSeconds, promised: q.timing?.productionDays ?? 5 });
  }
  const hours = { state: maker.state, workdays: maker.workdays, cutoffHour: maker.cutoffHour, handlingDays: maker.handlingDays, dailyPrintHours: maker.dailyPrintHours };
  // A price worked out by hand comes with the maker's own number of days and no print time.
  return (work[0].printSeconds ? readyDay(new Date(), hours, work) : dispatchDay(new Date(), hours, { productionDays: work[0].promised })).day;
}

/** The maker takes the job, with everything in the parcel. Dates are worked out again from now. */
export async function acceptOrder(userId: string, orderId: string): Promise<Order> {
  return db.transaction(async (tx) => {
    const { maker, job, asked } = await offerForUser(tx, userId, orderId);
    if (asked[0].a.respondBy < new Date()) throw new Refused("The time to accept this job has passed.", 409);
    const plan = await planFor(tx, maker, asked), taken: Order[] = [];
    for (const { o, a } of asked) {
      // Keep the promised date when we can still meet it.
      const late = !o.dispatchBy || plan > o.dispatchBy;
      const transit = o.dispatchBy && o.arriveFrom && o.arriveTo && o.shipTo ? shift(o, plan) : null;
      const dates = late ? { dispatchBy: plan, arriveFrom: o.delivery === "collect" ? plan : (transit?.from ?? null), arriveTo: o.delivery === "collect" ? plan : (transit?.to ?? null) } : {};
      await tx.update(A).set({ status: "accepted", respondedAt: new Date() }).where(eq(A.id, a.id));
      taken.push(await move(tx, o, "accepted", { actor: "maker", userId, message: `${maker.displayName} accepted your order.${late && o.dispatchBy ? ` It will be ${o.delivery === "ship" ? "posted" : "ready"} by ${day(plan)}.` : ""}` }, {
        makerId: maker.id, printerId: a.printerId, platformFeeCents: o.totalCents - a.earningsCents, price: { ...o.price, earningsCents: a.earningsCents, platformFeeCents: o.totalCents - a.earningsCents }, ...dates,
      }));
      await tx.insert(schema.threads).values({ orderId: o.id, makerId: maker.id }).onConflictDoNothing();
    }
    const [o] = taken, title = titles(job);
    await notify(tx, o.userId, { title: `${maker.displayName} accepted ${title}`, href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: "order-accepted", to: o.email, orderId: o.id, dedupeKey: `order-accepted:${asked[0].a.id}`, subject: `${maker.displayName} has accepted your order`,
      body: [`${maker.displayName} in ${maker.suburb} will print ${title}${job.length > 1 ? " and post them together" : ""}.`, [[o.delivery === "ship" ? "Posted by" : "Ready by", o.dispatchBy ? day(o.dispatchBy) : "To be confirmed"], ...(o.arriveTo && o.delivery === "ship" ? [["Expected by", day(o.arriveTo)] as [string, string]] : [])], "You can message them from your order page."],
      action: { label: "See your order", url: orderLink(o) },
    });
    return taken.find((x) => x.id === orderId)!;
  });
}

/** Moves the arrival window by the same carrier time that was quoted. */
function shift(o: Order, dispatch: string) {
  const days = (a: string, b: string) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000));
  const working = (n: number) => Math.max(1, Math.round((n * 5) / 7));
  return arrivalWindow(dispatch, { min: working(days(o.dispatchBy!, o.arriveFrom!)), max: working(days(o.dispatchBy!, o.arriveTo!)) }, o.shipTo!.state as State);
}

const UNSAFE = "This should not be printed" satisfies (typeof DECLINE_REASONS)[number];

export async function declineOrder(userId: string, orderId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { maker, job } = await offerForUser(tx, userId, orderId);
    if (reason === UNSAFE) {
      // Sending it to the next maker would only repeat the question, so it waits for a person.
      await tx.insert(schema.reports).values({ orderId, reason: `${maker.displayName} says this should not be printed.`, reporterUserId: userId });
      await closeOffer(tx, job, "declined", { actor: "system", reason, message: job.length > 1 ? "We are taking a closer look at one of the files in this parcel before anything in it is printed. You can still cancel." : "We are taking a closer look at this file before it is printed. You can still cancel for a full refund." });
      return;
    }
    // The customer is told it moved on. The reason is for the maker's record and for staff.
    await closeOffer(tx, job, "declined", { actor: "maker", userId, reason, message: `${maker.displayName} could not take this one${await andNext(tx, job[0])}.` });
  });
}

/** A maker who already said yes has to pull out. Everything in the parcel goes back to the search. */
export async function giveUpOrder(userId: string, orderId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId), next = await andNext(tx, order);
    for (const o of await jobOf(tx, order)) {
      await tx.update(A).set({ status: "cancelled_by_maker", respondedAt: new Date(), reason }).where(and(eq(A.orderId, o.id), eq(A.status, "accepted")));
      await move(tx, o, "finding_maker", { actor: "maker", userId, message: `${maker.displayName} can no longer print this${next && `${next}. Your price stays the same`}.` }, { makerId: null, printerId: null });
    }
    await askAround(tx, order);
  });
}

export async function startPrinting(userId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId), job = await jobOf(tx, order), [o] = job, title = titles(job), one = job.length === 1;
    for (const x of job) await move(tx, x, "printing", { actor: "maker", userId, message: `${maker.displayName} has started printing.` });
    await notify(tx, o.userId, { title: `${title} ${one ? "is" : "are"} printing`, href: `/orders/${o.code}` });
    await sendEmail(tx, { kind: "order-printing", to: o.email, orderId: o.id, dedupeKey: `order-printing:${o.id}:${maker.id}`, subject: `${title} ${one ? "is" : "are"} printing`, body: [`${maker.displayName} has started your ${one ? "print" : "prints"}.`], action: { label: "See your order", url: orderLink(o) } });
  });
}

const TRACKING: Record<string, (n: string) => string> = {
  "Australia Post": (n) => `https://auspost.com.au/mypost/track/#/details/${encodeURIComponent(n)}`,
  StarTrack: (n) => `https://startrack.com.au/track/details/${encodeURIComponent(n)}`,
};

export async function markPosted(userId: string, orderId: string, i: { carrier: string; trackingNumber: string | null }): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, maker } = await orderForMaker(tx, userId, orderId);
    if (order.delivery !== "ship") throw new Refused("This order is being collected. Mark it as ready instead.", 409);
    const trackingUrl = i.trackingNumber ? (TRACKING[i.carrier]?.(i.trackingNumber) ?? null) : null;
    const job = await jobOf(tx, order), [o] = job, title = titles(job), one = job.length === 1;
    for (const x of job) {
      await scheduleFinish(tx, await move(tx, x, "dispatched", { actor: "maker", userId, message: `Posted with ${i.carrier}${i.trackingNumber ? `, tracking ${i.trackingNumber}` : ", without tracking"}.` }, { carrier: i.carrier, trackingNumber: i.trackingNumber, trackingUrl, dispatchedAt: new Date() }));
    }
    await notify(tx, o.userId, { title: `${title} ${one ? "is on its way" : "are on their way"}`, body: o.arriveTo ? `Expected by ${day(o.arriveTo)}.` : "", href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: "order-dispatched", to: o.email, orderId: o.id, dedupeKey: `order-dispatched:${o.id}`, subject: `${title} ${one ? "is on its way" : "are on their way"}`,
      body: [`${maker.displayName} has posted your order${one ? "" : " in one parcel"}.`, [["Carrier", i.carrier], ["Tracking", i.trackingNumber ?? "Not provided"], ...(o.arriveTo ? [["Expected by", day(o.arriveTo)] as [string, string]] : [])], one ? "When it arrives, check it over and confirm on your order page. The maker is paid after that." : "When it arrives, check each print and confirm it on its own order page. The maker is paid after that."],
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

