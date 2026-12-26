import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { count, dayMonth, money } from "../../lib/format";
import { db, schema, type Conn } from "../db";
import { arrivalWindow, dispatchDay } from "../delivery/calendar";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import { onOffer } from "../files/listed";
import type { Viewer } from "../files/service";
import { enqueue } from "../jobs/queue";
import { anySize, findPrinters, type Candidate } from "../matching/query";
import { site, userEmail } from "../orders/core";
import { journeyOf, track } from "../track";
import { priceManual } from "./pricing";
import { ableNow, askSoon, destOf, evaluate, getQuote, heldUntil, mustBeListed, quoteLink, type Quote } from "./service";

const { quotes: Q, manualQuotes: MQ, printers: P, makers: M } = schema;
const hoursAgo = (n: number) => new Date(Date.now() - n * 3600_000);
/** A price given before this is no longer good. */
const tooOld = () => hoursAgo(POLICY.quoteDays * 24);

/** When the slicer cannot price a part, people can. Says how many makers were asked. When there are none, we keep looking. */
export async function requestManualQuote(viewer: Viewer, quoteId: string, i: { /** Only when we know it already. */ email?: string | null; note: string }): Promise<number> {
  const q = await getQuote(viewer, quoteId), open = and(eq(Q.id, q.id), inArray(Q.status, ["needs_manual", "manual_requested"]));
  if (!["needs_manual", "manual_requested"].includes(q.status)) throw new Refused("This part already has a price.", 409);
  await mustBeListed(q);
  if (q.delivery === "ship" && !destOf(q)) throw new Refused("Tell us the suburb it is going to first, so makers can work out the postage.");
  await db.transaction(async (tx) => {
    // A fresh start. Whoever was only slow, or whose price has run out, may be asked again. Whoever said no is not.
    await tx.delete(MQ).where(and(eq(MQ.quoteId, q.id), isNull(MQ.declinedAt), or(and(isNull(MQ.answeredAt), lt(MQ.createdAt, hoursAgo(POLICY.askHours))), lt(MQ.answeredAt, tooOld()))));
    await tx.update(Q).set({ status: "manual_requested", askEmail: i.email ?? q.askEmail, askNote: i.note.slice(0, 1000), expiresAt: heldUntil() }).where(open);
  });
  return keepAsking(q.id);
}

/** A customer who would rather be told than look. Nobody has to: every answer is on the price's own page. */
export async function writeAboutPrice(viewer: Viewer, quoteId: string, email: string): Promise<void> {
  const q = await getQuote(viewer, quoteId);
  const [now] = await db.update(Q).set({ askEmail: email }).where(and(eq(Q.id, q.id), eq(Q.status, "manual_requested"))).returning({ id: Q.id });
  if (!now) throw new Refused("Nobody is working on a price for this any more.", 409);
}

const wanted = and(eq(Q.status, "manual_requested"), gt(Q.expiresAt, sql`now()`), onOffer(Q.designId));

/** Who has been asked about this part, and who of them still counts: able to do it, and either holding a good price or not slow yet. */
async function standing(conn: Conn, q: Quote) {
  const rows = await conn.select({ mq: MQ, makerId: P.makerId }).from(MQ).innerJoin(P, eq(P.id, MQ.printerId)).where(eq(MQ.quoteId, q.id));
  const able = new Set((await ableNow(q, rows.map((r) => r.mq.printerId), conn)).map((c) => c.printerId));
  return { rows, inPlay: rows.filter(({ mq }) => !mq.declinedAt && able.has(mq.printerId) && (mq.answeredAt ? mq.answeredAt > tooOld() : mq.createdAt > hoursAgo(POLICY.askHours))).length };
}

/**
 * Keeps a few makers working on a price for a part until the customer has picked one. Runs when they ask, when a maker passes,
 * goes away or turns up, and every hour, so nobody waits for somebody who will not answer. Safe to repeat. Says how many it asked.
 */
export async function keepAsking(quoteId: string): Promise<number> {
  const [seen] = await db.select().from(Q).where(and(eq(Q.id, quoteId), wanted));
  if (!seen) return 0;
  if (!(await standing(db, seen)).inPlay) {
    // Somebody may have turned up with the right printer. Then it needs no person at all.
    const next = await evaluate(seen);
    if (next.status === "priced") {
      await pricedAfterAll(seen, next);
      return 0;
    }
    if (next.status !== "needs_manual") {
      await enqueue(db, "quote.ask", { quoteId }, { runAt: new Date(Date.now() + 5000) });
      return 0;
    }
  }
  return db.transaction(async (tx) => {
    const [q] = await tx.select().from(Q).where(and(eq(Q.id, quoteId), wanted)).for("update");
    if (!q) return 0;
    const { rows, inPlay } = await standing(tx, q), room = Math.min(POLICY.asksAtOnce - inPlay, POLICY.maxAsks - rows.length);
    const found = room > 0 ? await findPrinters({ need: anySize(q.materialId), method: q.delivery, from: destOf(q), excludeUserId: q.userId, excludeMakers: rows.map((r) => r.makerId), limit: 30 }, tx) : [];
    // One question for each maker, about their nearest printer.
    const next = found.filter((c, n) => found.findIndex((x) => x.makerId === c.makerId) === n).slice(0, Math.max(0, room));
    for (const c of next) await askMaker(tx, q, c);
    if (!next.length && !inPlay && rows.length) await nobodyYet(tx, q, rows.length);
    return next.length;
  });
}

async function askMaker(tx: Conn, q: Quote, c: Candidate): Promise<void> {
  const [row] = await tx.insert(MQ).values({ quoteId: q.id, printerId: c.printerId }).onConflictDoNothing().returning();
  if (!row) return;
  const { email } = await userEmail(tx, c.makerUserId), subject = `Can you price ${q.title}?`;
  await notify(tx, c.makerUserId, { title: subject, href: "/maker/quotes" });
  await sendEmail(tx, {
    kind: "manual-quote-asked", to: email, dedupeKey: `manual-quote-asked:${row.id}`, subject,
    body: ["A customer has a part our slicer could not price by itself.", ...(q.problem ? [q.problem] : []), ...(q.askNote ? [`They said: “${q.askNote}”`] : []), `If you cannot do it, please pass, so somebody else gets the chance. After ${count(POLICY.askHours, "hour")} we ask another maker as well.`],
    action: { label: "Look at the part", url: site("/maker/quotes") },
  });
}

/** Everybody we could ask has passed, gone quiet or gone away. Said once for each time they ask, and we do keep looking. */
async function nobodyYet(tx: Conn, q: Quote, asked: number): Promise<void> {
  const subject = `No price for ${q.title} yet`;
  const first = q.askEmail && (await sendEmail(tx, {
    kind: "manual-quote-none", to: q.askEmail, dedupeKey: `manual-quote-none:${q.id}:${q.expiresAt.getTime()}`, subject,
    body: [asked === 1 ? "We asked one maker, and they have not given you a price." : `We asked ${asked} makers, and none of them has given you a price.`, `We keep looking until ${dayMonth(q.expiresAt)}. When somebody new can do it we ask them, and you hear from us when there is a price.`, "You could also try another material, or have a designer split it into smaller pieces."],
    action: { label: "See what you can do", url: quoteLink(q.id) },
  }));
  if (first) await notify(tx, q.userId, { title: subject, body: `We keep looking until ${dayMonth(q.expiresAt)}.`, href: `/quote/${q.id}` });
}

/** The slicer could price it once the right printer was there. */
async function pricedAfterAll(q: Quote, next: Partial<Quote>): Promise<void> {
  const saved = await db.transaction(async (tx) => {
    // If the customer changed something meanwhile, this price is for something else.
    const [now] = await tx.update(Q).set({ ...next, expiresAt: heldUntil() }).where(and(eq(Q.id, q.id), eq(Q.status, "manual_requested"), sql`date_trunc('milliseconds', ${Q.updatedAt}) = ${q.updatedAt.toISOString()}::timestamptz`)).returning();
    if (!now?.price) return false;
    const subject = `We can print ${q.title} now`, total = `${money(now.price.totalCents)}${q.delivery === "collect" ? ", and you collect it" : " including delivery"}`;
    await notify(tx, q.userId, { title: subject, body: `${total}.`, href: `/quote/${q.id}` });
    if (q.askEmail) await sendEmail(tx, { kind: "waitlist-match", to: q.askEmail, dedupeKey: `waitlist-match:${q.id}:${q.expiresAt.getTime()}`, subject, body: [`A maker with the right printer is taking orders now. It comes to ${total}.`, `The price is good until ${dayMonth(now.expiresAt)}.`], action: { label: "See the price", url: quoteLink(q.id) } });
    return true;
  });
  if (saved) await track(q.visitorId, "quote_priced", journeyOf(q), q.id);
}

/** Job, once an hour and whenever a maker comes or goes: has another look at every part somebody wants a price for. */
export async function checkAsking(): Promise<number> {
  const rows = await db.select({ id: Q.id }).from(Q).where(wanted);
  for (const { id } of rows) await askSoon(db, id);
  return rows.length;
}

async function mine(userId: string, id: string) {
  const [row] = await db.select({ mq: MQ, q: Q, maker: M, printer: P }).from(MQ).innerJoin(Q, eq(Q.id, MQ.quoteId)).innerJoin(P, eq(P.id, MQ.printerId)).innerJoin(M, eq(M.id, P.makerId)).where(and(eq(MQ.id, id), eq(M.userId, userId)));
  if (!row) throw new Refused("We could not find that request.", 404);
  return row;
}

export async function answerManualQuote(userId: string, id: string, i: { itemsCents: number; shippingCents: number; productionDays: number; note: string } | null): Promise<void> {
  const { mq, q, maker, printer } = await mine(userId, id);
  if (mq.answeredAt || mq.declinedAt || q.status !== "manual_requested") throw new Refused("This request has already been answered or withdrawn.", 409);
  await mustBeListed(q);
  if (q.expiresAt < new Date()) throw new Refused("This request has run out. The customer is no longer waiting for a price.", 409);
  if (!i) {
    await db.transaction(async (tx) => {
      await tx.update(MQ).set({ declinedAt: new Date() }).where(eq(MQ.id, id));
      await askSoon(tx, q.id);
    });
    return;
  }
  if (maker.status !== "active") throw new Refused("Your maker profile is suspended, so customers cannot order from you.", 403);
  if (maker.pausedAt) throw new Refused("You are paused, so the customer could not order from you. Take work again first, then send your price.", 409);
  if (!(await ableNow(q, [printer.id])).length) throw new Refused(`${printer.nickname} is not set up for this job any more. Check that it is taking work and that you have the material in stock.`, 409);
  const until = heldUntil(), shippingCents = q.delivery === "collect" ? 0 : i.shippingCents, subject = `${maker.displayName} can print ${q.title}`;
  await db.transaction(async (tx) => {
    await tx.update(MQ).set({ ...i, shippingCents, answeredAt: new Date() }).where(eq(MQ.id, id));
    // However late it comes, there is time to think it over.
    await tx.update(Q).set({ expiresAt: until }).where(eq(Q.id, q.id));
    await notify(tx, q.userId, { title: subject, body: `${money(i.itemsCents + shippingCents)}${q.delivery === "collect" ? ", and you collect it" : " including delivery"}.`, href: `/quote/${q.id}` });
    if (q.askEmail) await sendEmail(tx, {
      kind: "manual-quote-answered", to: q.askEmail, dedupeKey: `manual-quote-answered:${id}`, subject,
      body: [[["Print", money(i.itemsCents)], ["Delivery", shippingCents ? money(shippingCents) : "Collect"], ["Ready in", count(i.productionDays, "working day")], ["Good until", dayMonth(until)]], ...(i.note ? [`They said: “${i.note}”`] : [])],
      action: { label: "See the price", url: quoteLink(q.id) },
    });
  });
}

/** The customer picks one maker's price. From here it behaves like any other priced quote. */
export async function chooseManualQuote(viewer: Viewer, quoteId: string, manualId: string): Promise<void> {
  const q = await getQuote(viewer, quoteId);
  const [row] = await db.select({ mq: MQ, maker: M }).from(MQ).innerJoin(P, eq(P.id, MQ.printerId)).innerJoin(M, eq(M.id, P.makerId)).where(and(eq(MQ.id, manualId), eq(MQ.quoteId, q.id), isNull(MQ.declinedAt), isNotNull(MQ.answeredAt), gt(MQ.answeredAt, tooOld())));
  if (!row || q.status === "ordered") throw new Refused("That price is no longer available.", 409);
  await mustBeListed(q);
  await mustBeAble(q, row.mq.printerId);
  const { mq, maker } = row;
  const plan = dispatchDay(new Date(), { state: maker.state, workdays: maker.workdays, cutoffHour: maker.cutoffHour, handlingDays: maker.handlingDays, dailyPrintHours: maker.dailyPrintHours }, { productionDays: mq.productionDays! });
  const [rate] = await db.select().from(schema.makerShippingRates).where(and(eq(schema.makerShippingRates.makerId, maker.id), eq(schema.makerShippingRates.active, true))).orderBy(sql`${schema.makerShippingRates.transitDaysMax} desc`).limit(1);
  const arrive = q.delivery === "ship" && rate && q.destState ? arrivalWindow(plan.day, { min: rate.transitDaysMin, max: rate.transitDaysMax }, q.destState) : null;
  const [shelf] = await db.select({ colours: schema.printerMaterials.colours }).from(schema.printerMaterials).where(and(eq(schema.printerMaterials.printerId, mq.printerId), eq(schema.printerMaterials.materialId, q.materialId)));
  await db.update(Q).set({
    status: "priced", basis: "manual", printerId: mq.printerId, printerPinned: true, expiresAt: heldUntil(mq.answeredAt!), colour: (shelf?.colours.find((c) => c.name === q.colour) ?? shelf?.colours[0])?.name ?? q.colour,
    price: priceManual({ itemsCents: mq.itemsCents!, feeBps: env().PLATFORM_FEE_BPS, gstRegistered: maker.gstRegistered, shipping: { priceCents: mq.shippingCents!, label: q.delivery === "collect" ? `Collect in ${maker.suburb}` : "Postage quoted by the maker", source: q.delivery === "collect" ? "collect" : "manual" } }),
    timing: { dispatchBy: plan.day, arriveFrom: arrive?.from ?? (q.delivery === "collect" ? plan.day : null), arriveTo: arrive?.to ?? (q.delivery === "collect" ? plan.day : null), transitSource: q.delivery === "collect" ? "collect" : arrive ? "maker" : null, productionDays: mq.productionDays!, queueHours: 0 },
  }).where(eq(Q.id, q.id));
}

/** What both sides said about the part when it was priced by hand. It is part of what was paid for, so it stays with the order. */
export async function saidAbout(q: Pick<Quote, "id" | "basis" | "printerId" | "askNote">): Promise<{ customer: string; maker: string } | null> {
  const [r] = q.basis === "manual" && q.printerId ? await db.select({ note: MQ.note }).from(MQ).where(and(eq(MQ.quoteId, q.id), eq(MQ.printerId, q.printerId))) : [];
  return r && (r.note || q.askNote) ? { customer: q.askNote, maker: r.note } : null;
}

/** Nobody pays for a price that whoever gave it cannot keep. */
export async function mustBeAble(q: Quote, printerId: string): Promise<void> {
  if ((await ableNow(q, [printerId])).length) return;
  const [m] = await db.select({ name: M.displayName }).from(P).innerJoin(M, eq(M.id, P.makerId)).where(eq(P.id, printerId));
  throw new Refused(`${m?.name ?? "This maker"} is not taking orders right now, so their price for ${q.title} cannot be used. Open it to choose again.`, 409);
}
