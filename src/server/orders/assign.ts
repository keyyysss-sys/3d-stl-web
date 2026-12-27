import { and, eq, inArray, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { day, money, when } from "../../lib/format";
import { db, schema, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { enqueue } from "../jobs/queue";
import { findPrinters, findPrintersEach, type Candidate } from "../matching/query";
import { offerTogether, ratesFor, sizeOf, sliceFor, type Analysis, type Quote } from "../quotes/service";
import type { State } from "../delivery/calendar";
import { liveAssignment, lockOrder, logEvent, lookAtWaiting, move, O, orderLink, pointOf, site, userEmail, type Order } from "./core";
import { add, askAround, jobOf, searchAgain, titles } from "./parcel";
import type { OrderStatus } from "./state";
import { andNext, DECIDES, handPriced, REFUSED, sayStuck, thisRound, type Stuck } from "./stuck";

export { lookAtWaiting };
const A = schema.assignments;
const ids = (job: Order[]) => job.map((o) => o.id);
/** Paid, and without a maker. */
const LOOKING: OrderStatus[] = ["finding_maker", "waitlisted"];

const saidNo = async (job: Order[]) => (await db.selectDistinct({ id: A.makerId }).from(A).where(and(inArray(A.orderId, ids(job)), REFUSED))).map((r) => r.id);

/** A maker said one of these should not be printed, and staff have not cleared it. */
export async function onHold(conn: Conn, job: Order[]): Promise<boolean> {
  const [r] = await conn.select({ id: schema.reports.id }).from(schema.reports).where(and(inArray(schema.reports.orderId, ids(job)), inArray(schema.reports.status, ["open", "actioned"]))).limit(1);
  return !!r;
}

type Print = { o: Order; q: Quote; a: Analysis | null };
const printsOf = (job: Order[]): Promise<Print[]> => Promise.all(job.map(async (o) => {
  const [r] = await db.select({ q: schema.quotes, a: schema.modelAnalyses }).from(schema.quotes).leftJoin(schema.modelAnalyses, eq(schema.modelAnalyses.fileId, schema.quotes.modelFileId)).where(eq(schema.quotes.id, o.quoteId!));
  return { o, ...r };
}));

/** For each print, the printers one maker could use. A maker has to be able to take the whole job. */
type Team = Candidate[][];

const searchFor = ({ o, q, a }: Print, job: Print[]) => ({ need: { size: sizeOf(a!), materialId: q.materialId, autoOrient: q.autoOrient }, method: o.delivery, from: pointOf(o), excludeUserId: o.userId, quoteIds: job.map((p) => p.q.id) });

async function teamsFor(prints: Print[], excludeMakers: string[]): Promise<Team[]> {
  if (prints.some((p) => p.a?.status !== "ready")) return [];
  const able = await Promise.all(prints.map((p) => findPrinters({ ...searchFor(p, prints), excludeMakers, limit: prints.length > 1 ? 40 : 8 })));
  if (prints.length === 1) return able[0].map((c) => [[c]]);
  return [...new Set(able[0].map((c) => c.makerId))].map((id) => able.map((list) => list.filter((c) => c.makerId === id))).filter((t) => t.every((printers) => printers.length)).slice(0, 8);
}

/** The printers the customer chose, if every one of them can still take its print. */
async function chosenTeam(prints: Print[], excludeMakers: string[]): Promise<Team | null> {
  const found = await Promise.all(prints.map((p) => (p.q.printerId ? findPrinters({ ...searchFor(p, prints), excludeMakers, printerId: p.q.printerId, limit: 1 }) : [])));
  return found.every((f) => f.length) && new Set(found.map(([c]) => c.makerId)).size === 1 ? found : null;
}

/**
 * Finds the next maker for a paid job and asks them. Runs as a job and is safe to repeat.
 *
 * The rules: never offer to a printer that cannot make the part, never ask somebody who said no again,
 * never charge the customer more than they paid, and never go quiet when nobody is left.
 *
 * An order on the waiting list is searched for in the same way, but quietly: it stays there until somebody can take it.
 */
export async function offerOrder(orderId: string): Promise<"offered" | "waiting" | "skipped" | "none"> {
  const [order] = await db.select().from(O).where(eq(O.id, orderId));
  if (!order || order.kind !== "print" || !LOOKING.includes(order.status)) return "skipped";
  const job = await jobOf(db, order);
  if ((await liveAssignment(db, orderId)) || (await onHold(db, job))) return "skipped";
  const prints = await printsOf(job);
  const [past, round, refused] = await Promise.all([
    db.select({ makerId: A.makerId }).from(A).where(eq(A.orderId, orderId)),
    db.select({ makerId: A.makerId, at: A.createdAt }).from(A).where(thisRound(orderId)),
    saidNo(job),
  ]);
  const attempt = past.length + 1;

  const hand = await handPriced(db, order, prints[0].q);
  if (hand?.can === "now") return (await makeOffer(job, [{ c: hand.c, sliceId: null, earningsCents: order.price.earningsCents, quantity: prints[0].q.quantity }], attempt)) === "offered" ? "offered" : "skipped";
  if (hand) return endOfTheLine(job, { why: hand.can === "no" ? "theirs" : hand.can, maker: hand.maker });

  // After this many the customer hears that it is not going well and can have their money back. We carry on, but only with makers nobody has asked.
  const enough = round.length >= POLICY.maxOffers;
  if (enough && order.status === "finding_maker") return endOfTheLine(job, { why: "asked", asked: new Set(round.map((p) => p.makerId)).size });
  // Until then, someone who was simply paused or too slow may be asked again the next day. Someone who said no is not.
  const exclude = [...new Set([...refused, ...(enough ? past : round.filter((p) => p.at > new Date(Date.now() - 24 * 3600_000))).map((p) => p.makerId)])];
  // The customer chose a printer, so it goes first the first time round.
  const chosen = past.length === 0 ? await chosenTeam(prints, exclude) : null;
  const teams = [...(chosen ? [chosen] : []), ...(await teamsFor(prints, exclude))];
  const rates = await ratesFor([...new Set(teams.map((t) => t[0][0].makerId))]);
  const paid = add(job, (o) => o.totalCents);
  let dearer = false, beaten = false;
  for (const team of teams) {
    const found = await Promise.all(prints.map(async ({ q, a }, n) => {
      for (const candidate of team[n]) {
        const slice = await sliceFor(db, q, a!, candidate);
        if (slice && slice.status !== "failed") return { candidate, slice, size: sizeOf(a!), quantity: q.quantity };
      }
      return null;
    }));
    const parts = found.filter((p) => p !== null);
    if (parts.length < prints.length) continue;
    if (parts.some((p) => p.slice.status !== "done")) {
      // Give the nearest printer a fair chance to be priced before looking further away.
      await enqueue(db, "order.offer", { orderId }, { runAt: new Date(Date.now() + 4000) });
      return "waiting";
    }
    const offer = await offerTogether({ parts, method: order.delivery!, dest: destOfOrder(order), rates: rates.get(parts[0].candidate.makerId) ?? [] });
    if (!offer) continue;
    if (team !== chosen && add(offer.prices, (p) => p.totalCents) > paid) {
      dearer = true;
      continue;
    }
    const earnings = team === chosen ? job.map((o) => o.price.earningsCents) : shareOut(job, add(offer.prices, (p) => p.earningsCents));
    const said = await makeOffer(job, parts.map((p, n) => ({ c: p.candidate, sliceId: p.slice.id, earningsCents: earnings[n], quantity: p.quantity })), attempt,
      async (tx) => (await findPrintersEach(prints.map((p, n) => ({ ...searchFor(p, prints), printerId: parts[n].candidate.printerId, limit: 1 })), tx)).every((c) => c.length));
    if (said !== "taken") return said;
    beaten = true;
  }
  // Others were quicker, so what we know is out of date. Somebody we did not look at may still be free.
  if (beaten) {
    await enqueue(db, "order.offer", { orderId });
    return "waiting";
  }
  return endOfTheLine(job, { why: dearer ? "price" : "nobody" });
}

/** A new maker gets at least what they would have asked. Any gap comes out of our commission, never the customer. */
export function shareOut(job: Pick<Order, "totalCents" | "platformFeeCents">[], asked: number): number[] {
  let gap = asked - add(job, (o) => o.totalCents - o.platformFeeCents);
  return job.map((o) => {
    const more = Math.min(Math.max(gap, 0), o.platformFeeCents);
    gap -= more;
    return o.totalCents - o.platformFeeCents + more;
  });
}

const destOfOrder = (o: Order) => (o.shipTo ? { state: o.shipTo.state as State, postcode: o.shipTo.postcode } : null);

type Ask = { c: Candidate; sliceId: string | null; earningsCents: number; quantity: number };

/** `free` looks again whether they can take it, once nobody else can give them a job at the same moment. A price they gave by hand is theirs whatever else they have. */
async function makeOffer(looked: Order[], asks: Ask[], attempt: number, free?: (tx: Conn) => Promise<boolean>): Promise<"offered" | "skipped" | "taken"> {
  const respondBy = new Date(Date.now() + env().MAKER_RESPONSE_HOURS * 3600_000), { c } = asks[0], byHand = !asks[0].sliceId;
  return db.transaction(async (tx) => {
    const o = await lockOrder(tx, looked[0].id), job = await jobOf(tx, o);
    // If a print was cancelled while we were looking, that booked a new search for the rest.
    if (!LOOKING.includes(o.status) || job.length !== looked.length || (await liveAssignment(tx, o.id))) return "skipped";
    if (free) {
      await tx.select({ id: schema.makers.id }).from(schema.makers).where(eq(schema.makers.id, c.makerId)).for("no key update");
      if (!(await free(tx))) return "taken";
    }
    const waited = o.status === "waitlisted";
    if (waited) for (const x of job) await move(tx, x, "finding_maker", { actor: "system", message: byHand ? `${c.makerName} is back.` : "A compatible maker has become available." }, { makerId: null, printerId: null });
    const answer = `They have until ${when(respondBy)} to accept.`;
    for (const [n, x] of job.entries()) {
      const ask = asks[n];
      const [row] = await tx.insert(A).values({ orderId: x.id, makerId: ask.c.makerId, printerId: ask.c.printerId, attempt, distanceKm: ask.c.distanceKm, sliceId: ask.sliceId, earningsCents: ask.earningsCents, respondBy }).returning();
      await logEvent(tx, x.id, { actor: "system", message: `Sent to ${attempt === 1 || byHand ? "" : "the next nearest maker, "}${c.makerName} in ${c.suburb}. ${answer}` });
      await enqueue(tx, "order.offer-expired", { assignmentId: row.id }, { runAt: respondBy, dedupeKey: `offer-expired:${row.id}` });
    }
    const title = titles(job), one = job.length === 1, earns = money(add(asks, (a) => a.earningsCents)), key = `${o.id}:${attempt}`;
    const maker = await userEmail(tx, c.makerUserId);
    await notify(tx, c.makerUserId, { title: `New job: ${title}`, body: `You earn ${earns}. Reply by ${when(respondBy)}.`, href: `/maker/jobs/${o.code}` });
    await sendEmail(tx, {
      kind: "maker-new-order", to: maker.email, orderId: o.id, dedupeKey: `maker-new-order:${key}`, subject: `New job: ${title}`,
      body: [byHand
        ? `${o.customerName.split(" ")[0]} has paid the price you gave for this print. Please accept or decline by ${when(respondBy)}. It was your price, so nobody else can take it. If you cannot, they can have their money back.`
        : `${o.customerName.split(" ")[0]} has paid for ${one ? "this print" : `these ${job.length} prints`} and you are the closest maker who can do ${one ? "it" : "them together"}. Please accept or decline by ${when(respondBy)}. After that ${one ? "it goes" : "they go"} to someone else.`,
        [...(one ? [["Quantity", String(asks[0].quantity)], ["Printer", c.printerName]] : job.map((x, n) => [x.title, `${asks[n].quantity} on ${asks[n].c.printerName}`])), ["You earn", earns], [o.delivery === "ship" ? "Post by" : "Ready by", o.dispatchBy ? day(o.dispatchBy) : "To agree"]] as [string, string][],
        ...(one ? [] : ["They go in one parcel, so you take all of them or none."])],
      action: { label: "See the job", url: site(`/maker/jobs/${o.code}`) },
    });
    // They know who they paid, and whom they asked again themselves. Anything else is news.
    if (waited || (attempt > 1 && !byHand)) {
      await notify(tx, o.userId, { title: `${title} ${one ? "has" : "have"} gone to ${waited ? c.makerName : "another maker"}`, body: `${waited ? "" : `${c.makerName} in ${c.suburb}. `}The price stays the same.`, href: `/orders/${o.code}` });
      await sendEmail(tx, {
        kind: "order-reassigned", to: o.email, orderId: o.id, dedupeKey: `order-reassigned:${key}`, subject: `We have asked ${waited ? c.makerName : "another maker"} to print ${title}`,
        body: [`${byHand ? `${c.makerName} is back, so we have asked them to print ${title}.` : `${waited ? "A maker has come free" : `The maker before could not take ${one ? "this one" : "these"}`}, so we have asked ${c.makerName} in ${c.suburb}. They have a compatible printer and the material in stock.`} They have until ${when(respondBy)} to answer.`, `Your price stays at ${money(add(job, (x) => x.totalCents))}. If your delivery date changes we will tell you as soon as they accept.`, "You can still cancel for a full refund until printing starts."],
        action: { label: "See your order", url: orderLink(o) },
      });
    }
    return "offered";
  });
}

/** A paid job that nobody has been asked about and nothing is looking after, for example because the search crashed. Starts it again. */
export async function findForgotten(now = new Date()): Promise<number> {
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600_000).toISOString();
  const { rows } = await db.execute<{ id: string }>(sql`
    select distinct on (coalesce(o.parcel_id, o.id)) o.id from orders o
    where o.kind = 'print' and o.status = 'finding_maker' and o.updated_at < ${ago(1 / 12)}::timestamptz and not exists (
      select 1 from orders m where (m.id = o.id or m.parcel_id = o.parcel_id) and (
        exists (select 1 from assignments a where a.order_id = m.id and a.status in ('offered', 'accepted'))
        or exists (select 1 from reports r where r.order_id = m.id and r.status in ('open', 'actioned'))
        or exists (select 1 from jobs j where j.kind = 'order.offer' and j.payload->>'orderId' = m.id::text and (j.status in ('queued', 'running') or (j.status = 'dead' and j.created_at > ${ago(6)}::timestamptz)))))
    limit 50`);
  for (const { id } of rows) await enqueue(db, "order.offer", { orderId: id });
  return rows.length;
}

/** Nobody left to ask. The customer hears about it and keeps control of their money. */
async function endOfTheLine(looked: Order[], s: Stuck): Promise<"none" | "skipped"> {
  return db.transaction(async (tx) => {
    const o = await lockOrder(tx, looked[0].id), job = await jobOf(tx, o), decides = DECIDES.includes(s.why);
    if (!LOOKING.includes(o.status) || job.length !== looked.length || (await liveAssignment(tx, o.id))) return "skipped";
    // They know it is waiting, and may have chosen to. The one thing worth telling them is that waiting has become pointless.
    if (o.status === "waitlisted" && s.why !== "theirs" && s.why !== "slow") return "none";
    const one = job.length === 1, { log, subject, body } = sayStuck(s, titles(job), one);
    for (const x of job) await move(tx, x, decides ? "needs_customer" : "waitlisted", { actor: "system", message: log });
    await notify(tx, o.userId, { title: subject, body: decides ? "" : "You can cancel for a full refund at any time.", href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: decides ? "order-needs-decision" : "order-waitlisted", to: o.email, orderId: o.id, dedupeKey: `order-stuck:${o.id}:${Date.now()}`, subject,
      // Fewer prints are easier to place, so say that cancelling one of them is a way forward.
      body: one ? body : [body[0], "These go in one parcel from one maker, who has to be able to print all of them. If you cancel one, we ask again for the rest.", ...body.slice(1)],
      action: { label: decides ? "Choose what happens next" : "See your order", url: orderLink(o) },
    });
    return "none";
  });
}

/** Ends an offer that was not accepted and starts looking for the next maker. Lock the order first. Says whether there was one to end. */
export async function closeOffer(tx: Conn, job: Order[], status: "declined" | "expired" | "withdrawn", by: { actor: "maker" | "system"; userId?: string; reason?: string; message: string }): Promise<boolean> {
  const closed = await tx.update(A).set({ status, respondedAt: new Date(), reason: by.reason ?? null }).where(and(inArray(A.orderId, ids(job)), eq(A.status, "offered"))).returning({ orderId: A.orderId });
  for (const a of closed) await logEvent(tx, a.orderId, { actor: by.actor, userId: by.userId, message: by.message });
  if (closed.length) {
    await askAround(tx, job[0]);
    await lookAtWaiting(tx);
  }
  return closed.length > 0;
}

/** Job: the deadline passed. Does nothing if the maker answered in time. */
export async function expireOffer(assignmentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [seen] = await tx.select({ orderId: A.orderId }).from(A).where(eq(A.id, assignmentId));
    if (!seen) return;
    const o = await lockOrder(tx, seen.orderId);
    const [a] = await tx.select({ status: A.status, respondBy: A.respondBy, name: schema.makers.displayName }).from(A).innerJoin(schema.makers, eq(schema.makers.id, A.makerId)).where(eq(A.id, assignmentId));
    if (a.status !== "offered" || a.respondBy > new Date()) return;
    await closeOffer(tx, await jobOf(tx, o), "expired", { actor: "system", message: `${a.name} did not answer in time${await andNext(tx, o)}.` });
  });
}

/** Staff take the job off whoever has it and start a new round of offers. */
export async function moveJobOn(tx: Conn, order: Order, staffId: string): Promise<void> {
  const job = await jobOf(tx, order), title = titles(job), a = await liveAssignment(tx, order.id), theirs = !(await andNext(tx, order));
  if (a) {
    await tx.update(A).set({ status: "withdrawn", respondedAt: new Date(), reason: "Moved by our team" }).where(and(inArray(A.orderId, ids(job)), inArray(A.status, ["offered", "accepted"])));
    await lookAtWaiting(tx);
    const [m] = await tx.select({ userId: schema.makers.userId }).from(schema.makers).where(eq(schema.makers.id, a.makerId));
    const body = `Our team has ${theirs ? "taken this job back" : `given ${job.length === 1 ? "this job" : "these jobs"} to someone else`}. Please do not print ${job.length === 1 ? "it" : "them"}.`, subject = theirs ? `${title} is no longer with you` : `${title} ${job.length === 1 ? "has" : "have"} moved to another maker`;
    await notify(tx, m.userId, { title: subject, body, href: `/maker/jobs/${order.code}` });
    await sendEmail(tx, { kind: "maker-order-withdrawn", to: (await userEmail(tx, m.userId)).email, orderId: order.id, dedupeKey: `maker-order-withdrawn:${a.id}`, subject, body: [body], action: { label: "See your jobs", url: site("/maker") } });
  }
  await searchAgain(tx, job, { actor: "staff", userId: staffId, message: !theirs ? "Our team is looking for another maker for you. Your price stays the same." : a ? "Our team has taken this job back from the maker." : "Our team has asked the maker again." });
}

/** Pausing takes back jobs that were offered but not yet accepted, so customers are not left waiting. Says how many. */
export async function withdrawOffers(tx: Conn, where: { makerId: string } | { printerId: string }): Promise<number> {
  const rows = await tx.select({ orderId: A.orderId }).from(A).where(and(eq(A.status, "offered"), "makerId" in where ? eq(A.makerId, where.makerId) : eq(A.printerId, where.printerId))).orderBy(A.orderId);
  let handedBack = 0;
  for (const { orderId } of rows) {
    const job = await jobOf(tx, await lockOrder(tx, orderId));
    if (await closeOffer(tx, job, "withdrawn", { actor: "system", message: `The maker is no longer available${await andNext(tx, job[0])}.` })) handedBack++;
  }
  return handedBack;
}

/** Job: searches again for every paid order on the waiting list. Says how many there are. */
export async function checkWaitlist(): Promise<number> {
  const { rows } = await db.execute<{ id: string; parcel_id: string | null }>(sql`
    select distinct on (coalesce(o.parcel_id, o.id)) o.id, o.parcel_id from orders o
    where o.kind = 'print' and o.status = 'waitlisted' and not exists (
      select 1 from reports r join orders m on m.id = r.order_id where (m.id = o.id or m.parcel_id = o.parcel_id) and r.status in ('open', 'actioned'))`);
  for (const r of rows) await askAround(db, { id: r.id, parcelId: r.parcel_id });
  return rows.length;
}
