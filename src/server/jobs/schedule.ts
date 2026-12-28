import { and, desc, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { describeError } from "../../lib/describe-error";
import { db, schema } from "../db";
import { tellStaff } from "../email/outbox";
import { sliceAhead } from "../catalogue/prices";
import { findForgotten, lookAtWaiting } from "../orders/assign";
import { closeCheckout } from "../orders/attempts";
import { site } from "../orders/core";
import { Refused } from "../errors";
import { askIfPaid } from "../payments/service";
import { remindUnfinished } from "../orders/unfinished";
import { paymentMode } from "../payments/driver";
import { askStudentsAgain } from "../people/students";
import { tellNobody } from "../requests/asked";
import { buryJob } from "./handlers";
import { enqueue, NEVER_ENDED, releaseStale } from "./queue";

/** A payment page has run out. Either nobody paid, or they did and we never heard. */
async function closeOrRecord(checkoutId: string, now: Date): Promise<void> {
  try {
    await closeCheckout(checkoutId, "The payment page expired.").catch(async (e) => {
      if (!(e instanceof Refused)) throw e;
      if ((await askIfPaid(checkoutId)) !== "paid") return;
      await tellStaff(db, {
        kind: "staff-payment", dedupeKey: `staff-no-messages:${now.toISOString().slice(0, 10)}`, subject: "Stripe’s messages are not reaching us",
        body: ["A customer paid, and we only found out by asking Stripe. Their order is safe and going ahead, but it started late, and others will too.", "In Stripe’s dashboard, under Webhooks, check that the address is right and that messages are not failing. Then check that STRIPE_WEBHOOK_SECRETS matches."],
        action: { label: "Open the system page", url: site("/admin/system") },
      });
    });
  } catch (e) {
    console.error(JSON.stringify({ level: "error", msg: "payment page not closed", checkoutId, error: describeError(e) }));
  }
}

/** Housekeeping that runs every minute. Each step is safe to run twice or on several workers. */
export async function tick(now = new Date()): Promise<void> {
  for (const job of await releaseStale()) await buryJob(job, NEVER_ENDED).catch((e) => console.error(JSON.stringify({ level: "error", msg: "clean-up failed", job: job.id, error: describeError(e) })));

  const { checkouts: C, designSources: S, designSyncRuns: Run } = schema;
  // Payment pages nobody finished. Stripe also expires its own; this covers the case where its message never arrives.
  // A bank debit can take days to come through, so those are only asked about once an hour.
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600_000);
  for (const c of await db.select({ id: C.id }).from(C).where(and(eq(C.status, "open"), lt(C.expiresAt, ago(1 / 6)), now.getMinutes() === 0 ? undefined : gt(C.expiresAt, ago(1)))).orderBy(desc(C.expiresAt)).limit(50)) await closeOrRecord(c.id, now);

  for (const s of await db.select().from(S).where(and(eq(S.enabled, true), isNotNull(S.syncEveryHours)))) {
    const [recent] = await db.select({ id: Run.id }).from(Run).where(and(eq(Run.sourceId, s.id), gt(Run.startedAt, new Date(now.getTime() - s.syncEveryHours! * 3600_000)))).limit(1);
    if (!recent) await enqueue(db, "design.sync", { sourceId: s.id }, { dedupeKey: `sync:${s.id}`, maxAttempts: 3, background: true });
  }

  // Work gets finished without anybody saying so, so look at whoever is waiting for a maker again every hour.
  if (now.getMinutes() === 0) await lookAtWaiting(db);

  // Nobody should have to notice that a paid order has gone quiet.
  await findForgotten(now);

  // New listings and newly approved printers need slicing before they can show a price.
  if (now.getMinutes() % 5 === 0) await sliceAhead();

  // Somebody who studied last year may have finished since.
  if (now.getMinutes() === 11) await askStudentsAgain(now);

  // Designers go quiet without anybody saying so. Then the customer should ask somebody else.
  if (now.getMinutes() === 23) await tellNobody(db);

  // One reminder about an order somebody did not finish, if they asked for it.
  await remindUnfinished(now);

  const day = 24 * 3600_000;
  // Once a day. Finished jobs are kept long enough to tell when the last one ran.
  for (const kind of ["data.tidy", ...(paymentMode() === "stripe" ? ["payment.balance" as const] : [])] as const) {
    const [today] = await db.select({ id: schema.jobs.id }).from(schema.jobs).where(and(eq(schema.jobs.kind, kind), gt(schema.jobs.createdAt, new Date(now.getTime() - day)))).limit(1);
    if (!today) await enqueue(db, kind, {}, { dedupeKey: `daily:${kind}`, maxAttempts: 3, background: true });
  }

  if (now.getMinutes() === 7) {
    const old = new Date(now.getTime() - 14 * day), J = schema.jobs;
    // Finished jobs are only useful for a while. One that failed for good stays for staff to look at, but not whose address it was for.
    await db.delete(J).where(and(eq(J.status, "done"), lt(J.finishedAt, old)));
    await db.update(J).set({ payload: sql`${J.payload} - 'from'` }).where(and(eq(J.status, "dead"), sql`${J.payload} ? 'from'`, lt(J.finishedAt, old)));
  }
}
