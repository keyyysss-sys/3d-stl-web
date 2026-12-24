import { and, eq, inArray, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { day, money, when } from "../../lib/format";
import { db, schema, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { enqueue } from "../jobs/queue";
import { findPrinters, type Candidate } from "../matching/query";
import { offerFrom, ratesFor, sizeOf, sliceFor, type Quote } from "../quotes/service";
import type { State } from "../delivery/calendar";
import { liveAssignment, lockOrder, logEvent, move, O, orderLink, site, userEmail, type Assignment, type Order } from "./core";

const A = schema.assignments;

/** They said no, pulled out, or our team moved the job off them. Never asked about the same order again. */
const REFUSED = sql`(${A.status} in ('declined', 'cancelled_by_maker') or (${A.status} = 'withdrawn' and ${A.reason} is not null))`;
/** Offers since the order was placed, or since staff last sent it round again. */
const thisRound = (orderId: string) => and(eq(A.orderId, orderId), sql`${A.createdAt} > coalesce((select max(e.created_at) from order_events e where e.order_id = ${orderId} and e.actor = 'staff' and e.to_status = 'finding_maker'), '-infinity')`);

/** A maker said this should not be printed, and staff have not cleared it. */
export async function onHold(conn: Conn, orderId: string): Promise<boolean> {
  const [r] = await conn.select({ id: schema.reports.id }).from(schema.reports).where(and(eq(schema.reports.orderId, orderId), inArray(schema.reports.status, ["open", "actioned"]))).limit(1);
  return !!r;
}

/**
 * Finds the next maker for a paid order and asks them. Runs as a job and is safe to repeat.
 *
 * The rules: never offer to a printer that cannot make the part, never ask the same maker twice,
 * never charge the customer more than they paid, and never go quiet when nobody is left.
 */
export async function offerOrder(orderId: string): Promise<"offered" | "waiting" | "skipped" | "none"> {
  const [order] = await db.select().from(O).where(eq(O.id, orderId));
  if (!order || order.kind !== "print" || order.status !== "finding_maker" || (await liveAssignment(db, orderId)) || (await onHold(db, orderId))) return "skipped";
  const [q] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, order.quoteId!));
  const [a] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.modelFileId));
  const [past, round, refused] = await Promise.all([
    db.select({ id: A.id }).from(A).where(eq(A.orderId, orderId)),
    db.select({ makerId: A.makerId, at: A.createdAt }).from(A).where(thisRound(orderId)),
    db.select({ makerId: A.makerId }).from(A).where(and(eq(A.orderId, orderId), REFUSED)),
  ]);
  // Someone who was simply paused or too slow may be asked again later. Someone who said no is not.
  const recent = round.filter((p) => p.at > new Date(Date.now() - 24 * 3600_000));
  if (round.length >= POLICY.maxOffers) return endOfTheLine(order, 0);

  // A price typed in by one maker is that maker's promise. It cannot be handed to somebody else.
  if (q.basis === "manual") {
    if (past.length) return endOfTheLine(order, 1);
    const [c] = await findPrinters({ need: { size: [1, 1, 1], materialId: q.materialId, autoOrient: true }, printerId: q.printerId!, method: order.delivery, from: pointOf(order), ignoreCapacity: true, limit: 1 });
    if (!c) return endOfTheLine(order, 0);
    return makeOffer(order, q, c, { sliceId: null, earningsCents: order.price.earningsCents, attempt: 1 });
  }

  const search = { need: { size: sizeOf(a), materialId: q.materialId, autoOrient: q.autoOrient }, method: order.delivery, from: pointOf(order), excludeUserId: order.userId, excludeMakers: [...new Set([...refused, ...recent].map((p) => p.makerId))] };
  const nearest = await findPrinters({ ...search, limit: 8 });
  // The customer chose a printer, so it goes first the first time round.
  const chosen = past.length === 0 && q.printerId ? await findPrinters({ ...search, printerId: q.printerId, limit: 1 }) : [];
  const list = [...chosen, ...nearest.filter((c) => c.printerId !== chosen[0]?.printerId)];
  const rates = await ratesFor(list.map((c) => c.makerId));
  let dearer = 0;
  for (const c of list) {
    const slice = await sliceFor(db, q, a, c);
    if (slice?.status === "queued" || slice?.status === "running") {
      // Give the nearest printer a fair chance to be priced before looking further away.
      await enqueue(db, "order.offer", { orderId }, { runAt: new Date(Date.now() + 4000) });
      return "waiting";
    }
    if (slice?.status !== "done") continue;
    const first = c.printerId === q.printerId && past.length === 0;
    const offer = await offerFrom({ candidate: c, slice, size: sizeOf(a), quantity: q.quantity, method: order.delivery!, shippingId: first ? q.shippingRateId : null, dest: destOfOrder(order), rates: rates.get(c.makerId) ?? [] });
    if (!offer) continue;
    if (!first && offer.price.totalCents > order.totalCents) {
      dearer++;
      continue;
    }
    // A new maker gets at least what they would have asked. Any gap comes out of our commission, never the customer.
    const earningsCents = first ? order.price.earningsCents : Math.max(order.totalCents - order.platformFeeCents, offer.price.earningsCents);
    return makeOffer(order, q, c, { sliceId: slice.id, earningsCents, attempt: past.length + 1 });
  }
  return endOfTheLine(order, dearer);
}

const pointOf = (o: Order) => (o.destLat !== null && o.destLng !== null ? { lat: o.destLat, lng: o.destLng } : null);
const destOfOrder = (o: Order) => (o.shipTo ? { state: o.shipTo.state as State, postcode: o.shipTo.postcode } : null);

async function makeOffer(order: Order, q: Quote, c: Candidate, i: { sliceId: string | null; earningsCents: number; attempt: number }): Promise<"offered" | "skipped"> {
  const respondBy = new Date(Date.now() + env().MAKER_RESPONSE_HOURS * 3600_000);
  return db.transaction(async (tx) => {
    const o = await lockOrder(tx, order.id);
    if (o.status !== "finding_maker" || (await liveAssignment(tx, o.id))) return "skipped";
    const [row] = await tx.insert(A).values({ orderId: o.id, makerId: c.makerId, printerId: c.printerId, attempt: i.attempt, distanceKm: c.distanceKm, sliceId: i.sliceId, earningsCents: i.earningsCents, respondBy }).returning();
    await logEvent(tx, o.id, { actor: "system", message: i.attempt === 1 ? `Sent to ${c.makerName} in ${c.suburb}. They have until ${when(respondBy)} to accept.` : `Sent to the next nearest maker, ${c.makerName} in ${c.suburb}. They have until ${when(respondBy)} to accept.` });
    await enqueue(tx, "order.offer-expired", { assignmentId: row.id }, { runAt: respondBy, dedupeKey: `offer-expired:${row.id}` });
    const maker = await userEmail(tx, c.makerUserId);
    await notify(tx, c.makerUserId, { title: `New job: ${o.title}`, body: `You earn ${money(i.earningsCents)}. Reply by ${when(respondBy)}.`, href: `/maker/jobs/${o.code}` });
    await sendEmail(tx, {
      kind: "maker-new-order", to: maker.email, orderId: o.id, dedupeKey: `maker-new-order:${row.id}`, subject: `New job: ${o.title}`,
      body: [`${o.customerName.split(" ")[0]} has paid for this print and you are the closest maker who can do it. Please accept or decline by ${when(respondBy)}. After that it goes to someone else.`,
        [["Quantity", String(q.quantity)], ["Printer", c.printerName], ["You earn", money(i.earningsCents)], [o.delivery === "ship" ? "Post by" : "Ready by", o.dispatchBy ? day(o.dispatchBy) : "To agree"]]],
      action: { label: "See the job", url: site(`/maker/jobs/${o.code}`) },
    });
    if (i.attempt > 1) {
      await notify(tx, o.userId, { title: `${o.title} has gone to another maker`, body: `${c.makerName} in ${c.suburb}. The price stays the same.`, href: `/orders/${o.code}` });
      await sendEmail(tx, {
        kind: "order-reassigned", to: o.email, orderId: o.id, dedupeKey: `order-reassigned:${row.id}`, subject: `We have asked another maker to print ${o.title}`,
        body: [`The first maker could not take this one, so we have asked ${c.makerName} in ${c.suburb}. They have a compatible printer and the material in stock.`, `Your price stays at ${money(o.totalCents)}. If your delivery date changes we will tell you as soon as they accept.`, "You can still cancel for a full refund until printing starts."],
        action: { label: "See your order", url: orderLink(o) },
      });
    }
    return "offered";
  });
}

/** Nobody left to ask. The customer hears about it and keeps control of their money. */
async function endOfTheLine(order: Order, dearer: number): Promise<"none" | "skipped"> {
  return db.transaction(async (tx) => {
    const o = await lockOrder(tx, order.id);
    if (o.status !== "finding_maker" || (await liveAssignment(tx, o.id))) return "skipped";
    if (dearer > 0) {
      await move(tx, o, "needs_customer", { actor: "system", message: "Other makers can print this, but none for the price you paid. You choose what happens next." });
      await notify(tx, o.userId, { title: `${o.title} needs your decision`, href: `/orders/${o.code}` });
      await sendEmail(tx, {
        kind: "order-needs-decision", to: o.email, orderId: o.id, dedupeKey: `order-needs-decision:${o.id}:${Date.now()}`, subject: `Your choice needed on ${o.title}`,
        body: ["The makers we asked could not take this job. Others nearby could do it, but not for the price you paid, and we will not charge you more.", "You can wait for a maker at your price, or cancel and get all your money back."],
        action: { label: "Choose what happens next", url: orderLink(o) },
      });
      return "none";
    }
    await move(tx, o, "waitlisted", { actor: "system", message: "No compatible maker is free right now. We check again whenever one becomes available." });
    await tx.insert(schema.waitlist).values({ email: o.email, orderId: o.id, suburb: o.shipTo?.suburb, state: o.shipTo?.state as State | undefined, lat: o.destLat, lng: o.destLng });
    await notify(tx, o.userId, { title: `${o.title} is on the waiting list`, body: "You can cancel for a full refund at any time.", href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: "order-waitlisted", to: o.email, orderId: o.id, dedupeKey: `order-waitlisted:${o.id}:${Date.now()}`, subject: `${o.title} is on the waiting list`,
      body: ["Every maker with a compatible printer is busy or away. We will offer your order to the next one who comes free, at the price you paid.", "If you would rather not wait, cancel for a full refund at any time."],
      action: { label: "See your order", url: orderLink(o) },
    });
    return "none";
  });
}

/** Ends an offer that was not accepted and starts looking for the next maker. */
export async function closeOffer(tx: Conn, a: Assignment, status: "declined" | "expired" | "withdrawn", by: { actor: "maker" | "system"; userId?: string; reason?: string; message: string }): Promise<void> {
  await tx.update(A).set({ status, respondedAt: new Date(), reason: by.reason ?? null }).where(and(eq(A.id, a.id), eq(A.status, "offered")));
  await logEvent(tx, a.orderId, { actor: by.actor, userId: by.userId, message: by.message });
  await enqueue(tx, "order.offer", { orderId: a.orderId }, { dedupeKey: `offer:${a.orderId}` });
}

/** Job: the deadline passed. Does nothing if the maker answered in time. */
export async function expireOffer(assignmentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [a] = await tx.select().from(A).where(eq(A.id, assignmentId)).for("update");
    if (a?.status !== "offered" || a.respondBy > new Date()) return;
    const [m] = await tx.select({ name: schema.makers.displayName }).from(schema.makers).where(eq(schema.makers.id, a.makerId));
    await closeOffer(tx, a, "expired", { actor: "system", message: `${m.name} did not answer in time, so we are asking the next nearest maker.` });
  });
}

/** Staff take the job off whoever has it and start a new round of offers. */
export async function moveJobOn(tx: Conn, o: Order, staffId: string): Promise<void> {
  const a = await liveAssignment(tx, o.id);
  if (a) {
    await tx.update(A).set({ status: "withdrawn", respondedAt: new Date(), reason: "Moved by our team" }).where(eq(A.id, a.id));
    const [m] = await tx.select({ userId: schema.makers.userId }).from(schema.makers).where(eq(schema.makers.id, a.makerId));
    const body = "Our team has given this job to someone else. Please do not print it.";
    await notify(tx, m.userId, { title: `${o.title} has moved to another maker`, body, href: `/maker/jobs/${o.code}` });
    await sendEmail(tx, { kind: "maker-order-withdrawn", to: (await userEmail(tx, m.userId)).email, orderId: o.id, dedupeKey: `maker-order-withdrawn:${a.id}`, subject: `${o.title} has moved to another maker`, body: [body], action: { label: "See your jobs", url: site("/maker") } });
  }
  const message = "Our team is looking for another maker for you. Your price stays the same.";
  if (o.status === "finding_maker") await logEvent(tx, o.id, { actor: "staff", userId: staffId, to: "finding_maker", message });
  else await move(tx, o, "finding_maker", { actor: "staff", userId: staffId, message }, { makerId: null, printerId: null });
  await enqueue(tx, "order.offer", { orderId: o.id }, { dedupeKey: `offer:${o.id}` });
}

/** Pausing takes back jobs that were offered but not yet accepted, so customers are not left waiting. */
export async function withdrawOffers(tx: Conn, where: { makerId: string } | { printerId: string }): Promise<number> {
  const rows = await tx.select().from(A).where(and(eq(A.status, "offered"), "makerId" in where ? eq(A.makerId, where.makerId) : eq(A.printerId, where.printerId))).for("update");
  for (const a of rows) await closeOffer(tx, a, "withdrawn", { actor: "system", message: "The maker is no longer available, so we are asking the next nearest one." });
  return rows.length;
}

/** Job: a maker just became available. Offers them anything on the waiting list they could take. */
export async function checkWaitlist(limit = 20): Promise<number> {
  const rows = await db.select().from(O).where(and(eq(O.status, "waitlisted"), eq(O.kind, "print"))).orderBy(O.placedAt).limit(limit);
  let moved = 0;
  for (const o of rows) {
    if (await onHold(db, o.id)) continue;
    const [q] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, o.quoteId!));
    const [an] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.modelFileId));
    // Asked as many as we allow. Staff can start another round; trying again every hour would only send more emails.
    if ((await db.select({ id: A.id }).from(A).where(thisRound(o.id))).length >= POLICY.maxOffers) continue;
    const no = await db.select({ id: A.makerId }).from(A).where(and(eq(A.orderId, o.id), REFUSED));
    const found = q.basis === "manual" || an?.status !== "ready" ? [] : await findPrinters({ need: { size: sizeOf(an), materialId: q.materialId, autoOrient: q.autoOrient }, method: o.delivery, from: pointOf(o), excludeUserId: o.userId, excludeMakers: no.map((x) => x.id), limit: 1 });
    if (!found.length) continue;
    await db.transaction(async (tx) => {
      const fresh = await lockOrder(tx, o.id);
      if (fresh.status !== "waitlisted") return;
      await move(tx, fresh, "finding_maker", { actor: "system", message: "A compatible maker has become available." });
      await tx.update(schema.waitlist).set({ notifiedAt: new Date() }).where(and(eq(schema.waitlist.orderId, o.id), sql`${schema.waitlist.notifiedAt} is null`));
      await enqueue(tx, "order.offer", { orderId: o.id }, { dedupeKey: `offer:${o.id}` });
      moved++;
    });
  }
  return moved;
}
