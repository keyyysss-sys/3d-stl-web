import { describeError } from "../../lib/describe-error";
import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema, type Conn } from "../db";

/** Every background job and what it needs. */
export type JobPayloads = {
  "model.analyse": { fileId: string };
  "slice.run": { sliceId: string };
  "order.offer": { orderId: string };
  "order.offer-expired": { assignmentId: string };
  "order.auto-complete": { orderId: string };
  "email.send": { emailId: string };
  "payment.transfer": { orderId: string };
  "payment.refund": { refundId: string };
  "webhook.process": { eventId: string };
  "design.sync": { sourceId: string };
  "waitlist.check": { makerId: string };
  "data.tidy": Record<string, never>;
  "storage.remove": { key: string };
};
export type JobKind = keyof JobPayloads;
export type Job = typeof schema.jobs.$inferSelect;

type Options = { runAt?: Date; dedupeKey?: string; maxAttempts?: number };

/**
 * Adds a job inside the caller's transaction, so the job exists only if the change it belongs to
 * was saved. A second live job with the same dedupe key is ignored.
 */
export async function enqueue<K extends JobKind>(conn: Conn, kind: K, payload: JobPayloads[K], o: Options = {}): Promise<void> {
  await conn.insert(schema.jobs).values({ kind, payload, runAt: o.runAt, dedupeKey: o.dedupeKey, maxAttempts: o.maxAttempts }).onConflictDoNothing();
}

/** Takes the next due job. SKIP LOCKED lets any number of workers share the table. */
export async function claim(workerId: string, kinds?: JobKind[]): Promise<Job | null> {
  const only = kinds?.length ? sql`and kind in (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})` : sql``;
  const { rows } = await db.execute<{ id: string }>(sql`
    update jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = ${workerId}
    where id = (
      select id from jobs where status = 'queued' and run_at <= now() ${only}
      order by run_at for update skip locked limit 1
    ) returning id`);
  if (!rows[0]) return null;
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, rows[0].id));
  return job;
}

export async function markDone(job: Job): Promise<void> {
  await db.update(schema.jobs).set({ status: "done", finishedAt: new Date(), lastError: null, lockedAt: null }).where(eq(schema.jobs.id, job.id));
}

/** Seconds to wait before attempt n+1: 5, 20, 80, 320, capped at an hour, with jitter so retries spread out. */
export function backoffSeconds(attempts: number, random = Math.random()): number {
  return Math.min(3600, 5 * 4 ** (attempts - 1)) * (0.8 + random * 0.4);
}

/** Returns true when the job will not be tried again. */
export async function markFailed(job: Job, error: unknown): Promise<boolean> {
  const dead = job.attempts >= job.maxAttempts;
  await db.update(schema.jobs).set({
    status: dead ? "dead" : "queued",
    runAt: dead ? job.runAt : new Date(Date.now() + backoffSeconds(job.attempts) * 1000),
    lastError: describeError(error),
    finishedAt: dead ? new Date() : null,
    lockedAt: null,
  }).where(eq(schema.jobs.id, job.id));
  return dead;
}

/** A worker that died mid-job leaves it "running". After this long it goes back in the queue. */
export async function releaseStale(minutes = 15): Promise<number> {
  const r = await db.update(schema.jobs).set({ status: "queued", lockedAt: null })
    .where(and(eq(schema.jobs.status, "running"), lt(schema.jobs.lockedAt, new Date(Date.now() - minutes * 60_000)))).returning({ id: schema.jobs.id });
  return r.length;
}
