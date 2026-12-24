/**
 * Background worker. Slices, analyses, emails, matches and moves money. Run as many as needed:
 * they share one Postgres queue. Slicing can have its own machine with `WORKER_KINDS=slice.run,model.analyse`.
 */
import { describeError } from "../src/lib/describe-error";
import { hostname } from "node:os";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { closeDb } from "../src/server/db";
import { env } from "../src/server/env";
import { buryJob, runJob } from "../src/server/jobs/handlers";
import { claim, markDone, markFailed, type JobKind, type Takes } from "../src/server/jobs/queue";
import { tick } from "../src/server/jobs/schedule";

const id = `${hostname()}:${process.pid}`;
const kinds = process.env.WORKER_KINDS?.split(",").map((s) => s.trim()).filter(Boolean) as JobKind[] | undefined;
const log = (level: string, msg: string, extra: object = {}) => console.log(JSON.stringify({ level, msg, worker: id, at: new Date().toISOString(), ...extra }));

let stopping = false;
let lastBeat = Date.now();

async function lane(n: number, takes: Takes): Promise<void> {
  let idle = 100;
  while (!stopping) {
    lastBeat = Date.now();
    const job = await claim(`${id}#${n}`, takes).catch((e) => {
      log("error", "could not read the queue", { error: describeError(e) });
      return null;
    });
    if (!job) {
      await sleep(idle);
      idle = Math.min(1000, idle * 1.5);
      continue;
    }
    idle = 100;
    const started = Date.now();
    try {
      await runJob(job);
      await markDone(job);
      log("info", "job done", { kind: job.kind, job: job.id, ms: Date.now() - started });
    } catch (e) {
      const dead = await markFailed(job, e).catch(() => false);
      log(dead ? "error" : "warn", dead ? "job gave up" : "job will retry", { kind: job.kind, job: job.id, attempt: job.attempts, error: describeError(e, true) });
      if (dead) await buryJob(job, describeError(e)).catch((x) => log("error", "clean-up failed", { job: job.id, error: describeError(x) }));
    }
  }
}

async function clock(): Promise<void> {
  while (!stopping) {
    await tick().catch((e) => log("error", "housekeeping failed", { error: describeError(e, true) }));
    for (let i = 0; i < 60 && !stopping; i++) await sleep(1000);
  }
}

const port = Number(process.env.WORKER_HEALTH_PORT ?? 0);
const health = port ? createServer((_q, r) => {
  const ok = Date.now() - lastBeat < 10 * 60_000;
  r.writeHead(ok ? 200 : 503, { "content-type": "application/json" }).end(JSON.stringify({ ok, worker: id }));
}).listen(port) : null;

for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => {
  log("info", "finishing current jobs, then stopping");
  stopping = true;
});

// These can keep a lane busy for minutes. One lane more does only the rest, so a payment, an offer or an email never waits
// for the slicer. And one of the slow lanes leaves work nobody is waiting for alone, so a customer's file can start at once.
const SLOW: JobKind[] = ["model.analyse", "slice.run", "design.sync"];
const lanes: Takes[] = Array.from({ length: env().WORKER_CONCURRENCY }, (_, n) => ({ only: kinds, background: n > 0 || env().WORKER_CONCURRENCY === 1 }));
if (!kinds || kinds.some((k) => !SLOW.includes(k))) lanes.push({ only: kinds, except: SLOW });
log("info", "worker started", { lanes: lanes.length, kinds: kinds ?? "all" });
await Promise.all([...lanes.map((takes, n) => lane(n, takes)), ...(kinds ? [] : [clock()])]);
health?.close();
await closeDb();
