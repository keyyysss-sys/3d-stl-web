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
import { kindsFrom, lanesFor } from "../src/server/jobs/lanes";
import { claim, markDone, markFailed, type Takes } from "../src/server/jobs/queue";
import { tick } from "../src/server/jobs/schedule";

const id = `${hostname()}:${process.pid}`;
const kinds = kindsFrom(process.env.WORKER_KINDS);
const log = (level: string, msg: string, extra: object = {}) => console.log(JSON.stringify({ level, msg, worker: id, at: new Date().toISOString(), ...extra }));
// A log that cannot be written, for example because the disk is full, must not stop the work.
for (const out of [process.stdout, process.stderr]) out.on("error", () => {});

let stopping = false;
/** When a lane last read the queue. */
let lastBeat = Date.now();

async function lane(n: number, takes: Takes): Promise<void> {
  let idle = 100;
  while (!stopping) {
    const job = await claim(`${id}#${n}`, takes).then((j) => { lastBeat = Date.now(); return j; }, (e) => {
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

// On by default where it matters, and off on a developer's machine, where several workers may run at once.
const port = Number(process.env.WORKER_HEALTH_PORT || (env().NODE_ENV === "production" ? 3001 : 0));
const health = port ? createServer((_q, r) => {
  const ok = Date.now() - lastBeat < 10 * 60_000;
  r.writeHead(ok ? 200 : 503, { "content-type": "application/json" }).end(JSON.stringify({ ok, worker: id }));
}).listen(port) : null;

for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => {
  log("info", "finishing current jobs, then stopping");
  stopping = true;
});

const lanes = lanesFor(env().WORKER_CONCURRENCY, kinds);
log("info", "worker started", { lanes: lanes.length, kinds: kinds ?? "all" });
await Promise.all([...lanes.map((takes, n) => lane(n, takes)), ...(kinds ? [] : [clock()])]);
health?.close();
await closeDb();
