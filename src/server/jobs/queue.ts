import { describeError } from "../../lib/describe-error";
import { and, eq, gt, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema, type Conn } from "../db";

/** Somebody we asked says that we ask too often. That is no fault of the job, so it does not count as a try. */
export class TooFast extends Error {
  constructor(message: string, readonly seconds: number) { super(message); }
}
/** This one has to wait for its turn, and the rest of its kind does not. That does not count as a try either. */
export class NotYet extends Error {
  constructor(message: string, readonly seconds: number) { super(message); }
}
/** Work of a kind that has to wait, and until when. Each worker keeps its own. */
const resting = new Map<JobKind, number>();

/** Every background job and what it needs. */
export type JobPayloads = {
  "model.analyse": { fileId: string; /** Stands for the address of whoever waits for it. */ from?: string };
  "slice.run": { sliceId: string; from?: string };
  "order.offer": { orderId: string };
  "order.offer-expired": { assignmentId: string };
  "order.auto-complete": { orderId: string };
  "email.send": { emailId: string };
  "payment.transfer": { orderId: string };
  "payment.refund": { refundId: string };
  "payment.balance": Record<string, never>;
  "webhook.process": { eventId: string };
  "design.sync": { sourceId: string };
  "waitlist.check": Record<string, never>;
  "quote.ask": { quoteId: string };
  "data.tidy": Record<string, never>;
  "storage.remove": { key: string };
};
export type JobKind = keyof JobPayloads;
export type Job = typeof schema.jobs.$inferSelect;

type Options = { runAt?: Date; dedupeKey?: string; maxAttempts?: number; /** Nobody is waiting for it, so everything else goes first. */ background?: boolean; /** Nice to have soon: after what people wait for, before the rest of the background. */ soon?: boolean };
/** Work is done oldest first, so what counts as a year old comes before anything else in the background and keeps its own order. */
const AHEAD = 365 * 86_400_000;

/**
 * Adds a job inside the caller's transaction, so the job exists only if the change it belongs to
 * was saved. A second live job with the same dedupe key is ignored.
 */
export async function enqueue<K extends JobKind>(conn: Conn, kind: K, payload: JobPayloads[K], o: Options = {}): Promise<void> {
  await conn.insert(schema.jobs).values({ kind, payload, runAt: o.soon ? new Date(Date.now() - AHEAD) : o.runAt, dedupeKey: o.dedupeKey, maxAttempts: o.maxAttempts, background: o.background || o.soon }).onConflictDoNothing();
}

/** Somebody is waiting for this after all. From now on it is their share of the worker that it comes out of. */
export async function hurry(conn: Conn, dedupeKey: string | string[], from?: string): Promise<void> {
  const J = schema.jobs, theirs = sql`${J.payload} ->> 'from'`;
  await conn.update(J).set({ background: false, ...(from && { payload: sql`${J.payload} || jsonb_build_object('from', ${from}::text)` }) })
    .where(and(inArray(J.dedupeKey, [dedupeKey].flat()), eq(J.status, "queued"), or(eq(J.background, true), from ? sql`${theirs} is distinct from ${from}` : undefined)));
}

const list = (kinds: JobKind[]) => sql.join(kinds.map((k) => sql`${k}`), sql`, `);
/** The two kinds that keep a processor busy. */
export const SLOW: JobKind[] = ["model.analyse", "slice.run"];

/** Work that somebody waits for starts within seconds. After this many minutes something is wrong. */
const TOO_LONG = "10 minutes";
/**
 * Jobs that nobody seems to be doing. A line of files at the slicer is only busy, as long as it is working on one of them.
 * The worker sends the emails, so when it stops it cannot say so. The staff pages and `/api/health/worker` ask this instead.
 */
export const LEFT_LYING = sql`jobs.status = 'queued' and not jobs.background and jobs.run_at < now() - ${TOO_LONG}::interval and (jobs.kind not in (${list(SLOW)})
  or (not exists (select 1 from jobs d where d.status = 'running' and d.kind in (${list(SLOW)}) and d.locked_at > now() - ${TOO_LONG}::interval)
    and not exists (select 1 from jobs d where d.status = 'done' and d.kind in (${list(SLOW)}) and d.finished_at > now() - ${TOO_LONG}::interval)))`;
export async function workerKeepsUp(): Promise<boolean> {
  return !(await db.execute(sql`select 1 from jobs where ${LEFT_LYING} limit 1`)).rows.length;
}

/** Whether anybody else is waiting for a file to be read or sliced right now. */
export async function othersWait(from: string): Promise<boolean> {
  const { rows } = await db.execute(sql`select 1 from jobs where status = 'queued' and not background and run_at <= now() and kind in (${list(SLOW)}) and payload ->> 'from' is distinct from ${from} limit 1`);
  return rows.length > 0;
}

/** How many files the workers got through in the last five minutes. Asked for all the time when there is a line, and it hardly changes. */
let pace = { at: 0, files: 0 };
/**
 * How many files are read or sliced before the first of these jobs, and how long that takes going by the last five minutes. Null when it is not
 * in a line, because it is being worked on or next.
 */
export async function lineFor(keys: SQL): Promise<{ ahead: number; minutes: number | null } | null> {
  const { rows: [{ ahead }] } = await db.execute<{ ahead: number }>(sql`
    with mine as (select min(run_at) as at from jobs where status = 'queued' and not background and dedupe_key in (${keys}))
    select count(*)::int as ahead from (select 1 from jobs, mine where status = 'queued' and not background and run_at < mine.at and kind in (${list(SLOW)}) limit 5000) before`);
  if (!ahead) return null;
  if (Date.now() - pace.at > 15_000) {
    const { rows: [{ files }] } = await db.execute<{ files: number }>(sql`select count(*)::int as files from jobs where status = 'done' and kind in (${list(SLOW)}) and finished_at > now() - interval '5 minutes'`);
    pace = { at: Date.now(), files };
  }
  return { ahead, minutes: pace.files ? Math.ceil((ahead / pace.files) * 5) : null };
}

/** Nobody waits for this, but somebody would like to see it. */
export async function soon(conn: Conn, dedupeKeys: string[]): Promise<void> {
  const J = schema.jobs;
  if (dedupeKeys.length) await conn.update(J).set({ runAt: new Date(Date.now() - AHEAD) }).where(and(inArray(J.dedupeKey, dedupeKeys), eq(J.status, "queued"), eq(J.background, true), gt(J.runAt, new Date(Date.now() - AHEAD / 2))));
}

/** What one lane of a worker takes on. Leave everything out for all of it. */
export type Takes = { only?: JobKind[]; except?: JobKind[]; background?: boolean };

/** Takes the next due job: the longest waiting that somebody waits for, or else the oldest of the rest. SKIP LOCKED lets any number of workers share the table. */
export async function claim(workerId: string, t: Takes = {}): Promise<Job | null> {
  const except = [...(t.except ?? []), ...[...resting].flatMap(([kind, until]) => (until > Date.now() ? [kind] : []))];
  const which = sql`${t.only?.length ? sql`and kind in (${list(t.only)})` : sql``} ${except.length ? sql`and kind not in (${list(except)})` : sql``} ${t.background === false ? sql`and not background` : sql``}`;
  const { rows } = await db.execute<{ id: string }>(sql`
    update jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = ${workerId}
    where id = (
      select id from jobs where status = 'queued' and run_at <= now() ${which}
      order by background, run_at for update skip locked limit 1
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
  if (error instanceof TooFast || error instanceof NotYet) {
    const until = Date.now() + error.seconds * 1000;
    if (error instanceof TooFast) resting.set(job.kind as JobKind, until);
    await db.update(schema.jobs).set({ status: "queued", attempts: job.attempts - 1, runAt: new Date(until), lastError: describeError(error), lockedAt: null }).where(eq(schema.jobs.id, job.id));
    return false;
  }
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

export const NEVER_ENDED = "The worker stopped every time it tried this";
/**
 * A worker that died mid-job leaves it "running". After this long it goes back in the queue, unless that was its last try: a file that
 * brings the worker down would otherwise do so for ever. Returns the ones that are given up.
 */
export async function releaseStale(minutes = 15): Promise<Job[]> {
  const J = schema.jobs, last = sql`${J.attempts} >= ${J.maxAttempts}`;
  const rows = await db.update(J).set({ status: sql`case when ${last} then 'dead' else 'queued' end::job_status`, lastError: sql`case when ${last} then ${NEVER_ENDED} else ${J.lastError} end`, finishedAt: sql`case when ${last} then now() end`, lockedAt: null })
    .where(and(eq(J.status, "running"), lt(J.lockedAt, new Date(Date.now() - minutes * 60_000)))).returning();
  return rows.filter((j) => j.status === "dead");
}
