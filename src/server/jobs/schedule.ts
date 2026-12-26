import { and, eq, gt, inArray, isNotNull, lt } from "drizzle-orm";
import { db, schema } from "../db";
import { sliceAhead } from "../catalogue/prices";
import { findForgotten } from "../orders/assign";
import { closeCheckout } from "../orders/checkout";
import { remindUnfinished } from "../orders/unfinished";
import { paymentMode } from "../payments/driver";
import { askStudentsAgain } from "../people/students";
import { enqueue, releaseStale } from "./queue";

/** Housekeeping that runs every minute. Each step is safe to run twice or on several workers. */
export async function tick(now = new Date()): Promise<void> {
  await releaseStale();

  const { checkouts: C, designSources: S, designSyncRuns: Run, orders: O } = schema;
  // Payment pages nobody finished. Stripe also expires its own; this covers the case where its message never arrives.
  for (const c of await db.select({ id: C.id }).from(C).where(and(eq(C.status, "open"), lt(C.expiresAt, new Date(now.getTime() - 10 * 60_000)))).limit(50)) await closeCheckout(c.id, "The payment page expired.").catch(() => {});

  for (const s of await db.select().from(S).where(and(eq(S.enabled, true), isNotNull(S.syncEveryHours)))) {
    const [recent] = await db.select({ id: Run.id }).from(Run).where(and(eq(Run.sourceId, s.id), gt(Run.startedAt, new Date(now.getTime() - s.syncEveryHours! * 3600_000)))).limit(1);
    if (!recent) await enqueue(db, "design.sync", { sourceId: s.id }, { dedupeKey: `sync:${s.id}`, maxAttempts: 3, background: true });
  }

  // A new hour also means freed capacity, so look at the waiting list again.
  const [waiting] = await db.select({ id: O.id }).from(O).where(eq(O.status, "waitlisted")).limit(1);
  if (waiting && now.getMinutes() === 0) await enqueue(db, "waitlist.check", { makerId: "" }, { dedupeKey: "waitlist" });

  // Nobody should have to notice that a paid order has gone quiet.
  await findForgotten(now);

  // New listings and newly approved printers need slicing before they can show a price.
  if (now.getMinutes() % 5 === 0) await sliceAhead();

  // Somebody who studied last year may have finished since.
  if (now.getMinutes() === 11) await askStudentsAgain(now);

  // One reminder about an order somebody did not finish, if they asked for it.
  await remindUnfinished(now);

  const day = 24 * 3600_000;
  // Once a day. Finished jobs are kept long enough to tell when the last one ran.
  for (const kind of ["data.tidy", ...(paymentMode() === "stripe" ? ["payment.balance" as const] : [])] as const) {
    const [today] = await db.select({ id: schema.jobs.id }).from(schema.jobs).where(and(eq(schema.jobs.kind, kind), gt(schema.jobs.createdAt, new Date(now.getTime() - day)))).limit(1);
    if (!today) await enqueue(db, kind, {}, { dedupeKey: `daily:${kind}`, maxAttempts: 3, background: true });
  }

  // Finished jobs are only useful for a while.
  if (now.getMinutes() === 7) await db.delete(schema.jobs).where(and(inArray(schema.jobs.status, ["done"]), lt(schema.jobs.finishedAt, new Date(now.getTime() - 14 * day))));
}
