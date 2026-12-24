import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../email/outbox";
import { sliceAhead } from "../catalogue/prices";
import { findForgotten } from "../orders/assign";
import { closeCheckout } from "../orders/checkout";
import { site } from "../orders/core";
import { enqueue, releaseStale } from "./queue";

/** Housekeeping that runs every minute. Each step is safe to run twice or on several workers. */
export async function tick(now = new Date()): Promise<void> {
  await releaseStale();

  const { checkouts: C, designSources: S, designSyncRuns: Run, quotes: Q, orders: O } = schema;
  // Payment pages nobody finished. Stripe also expires its own; this covers the case where its message never arrives.
  for (const c of await db.select({ id: C.id }).from(C).where(and(eq(C.status, "open"), lt(C.expiresAt, new Date(now.getTime() - 10 * 60_000)))).limit(50)) await closeCheckout(c.id, "The payment page expired.").catch(() => {});

  for (const s of await db.select().from(S).where(and(eq(S.enabled, true), isNotNull(S.syncEveryHours)))) {
    const [recent] = await db.select({ id: Run.id }).from(Run).where(and(eq(Run.sourceId, s.id), gt(Run.startedAt, new Date(now.getTime() - s.syncEveryHours! * 3600_000)))).limit(1);
    if (!recent) await enqueue(db, "design.sync", { sourceId: s.id }, { dedupeKey: `sync:${s.id}`, maxAttempts: 3 });
  }

  // A new hour also means freed capacity, so look at the waiting list again.
  const [waiting] = await db.select({ id: O.id }).from(O).where(eq(O.status, "waitlisted")).limit(1);
  if (waiting && now.getMinutes() === 0) await enqueue(db, "waitlist.check", { makerId: "" }, { dedupeKey: "waitlist" });

  // Nobody should have to notice that a paid order has gone quiet.
  await findForgotten(now);

  // New listings and newly approved printers need slicing before they can show a price.
  if (now.getMinutes() % 5 === 0) await sliceAhead();

  // One reminder about an unfinished checkout, only to people who gave us their address and did not buy since.
  const day = 24 * 3600_000;
  const left = await db.select().from(C).where(and(eq(C.status, "expired"), lt(C.createdAt, new Date(now.getTime() - 3 * 3600_000)), gt(C.createdAt, new Date(now.getTime() - day)),
    sql`not exists (select 1 from checkouts c2 where lower(c2.email) = lower(${C.email}) and c2.status = 'paid' and c2.created_at > ${C.createdAt})`)).limit(50);
  for (const c of left) {
    const items = await db.select({ title: O.title }).from(O).innerJoin(Q, eq(Q.id, O.quoteId)).where(and(eq(O.checkoutId, c.id), or(eq(Q.status, "priced"), isNull(Q.status))));
    if (items.length) await sendEmail(db, { kind: "bag-reminder", to: c.email, dedupeKey: `bag-reminder:${c.email.toLowerCase()}:${now.toISOString().slice(0, 10)}`, subject: "Your print is still in your bag", body: [`You were part way through ordering ${items.map((i) => i.title).join(" and ")}. The price is saved, so you can finish whenever you like.`, "This is the only reminder we will send."], action: { label: "Open your bag", url: site("/bag") } });
  }

  // Once a day. Finished jobs are kept long enough to tell when the last one ran.
  const [tidied] = await db.select({ id: schema.jobs.id }).from(schema.jobs).where(and(eq(schema.jobs.kind, "data.tidy"), gt(schema.jobs.createdAt, new Date(now.getTime() - day)))).limit(1);
  if (!tidied) await enqueue(db, "data.tidy", {}, { dedupeKey: "tidy", maxAttempts: 3 });

  // Finished jobs are only useful for a while.
  if (now.getMinutes() === 7) await db.delete(schema.jobs).where(and(inArray(schema.jobs.status, ["done"]), lt(schema.jobs.finishedAt, new Date(now.getTime() - 14 * day))));
}
