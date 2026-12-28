import { setTimeout as sleep } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { sliceAhead } from "@/server/catalogue/prices";
import { db, schema } from "@/server/db";
import { env } from "@/server/env";
import { lanesFor } from "@/server/jobs/lanes";
import { claim, enqueue, markDone, NEVER_ENDED, releaseStale, workerKeepsUp } from "@/server/jobs/queue";
import { ensureSlice } from "@/server/slicing/service";
import { openShop, part } from "./shop";
import { drain, maker, upload, visitor } from "./world";

openShop();
/** What a restart of the database does to everyone who is connected. */
async function dropConnections() {
  const other = new pg.Client({ connectionString: env().DATABASE_URL });
  await other.connect();
  const { rowCount } = await other.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()");
  await other.end();
  return rowCount;
}
const taken = async (t?: Parameters<typeof claim>[1]) => (await claim("test", t))?.kind ?? null;
const pool = () => (globalThis as unknown as { __pool: pg.Pool }).__pool;
const inUse = () => pool().totalCount - pool().idleCount;

describe("a worker that has stopped", () => {
  const ago = (minutes: number) => ({ runAt: new Date(Date.now() - minutes * 60_000) });

  it("is noticed once something quick has waited too long", async () => {
    await enqueue(db, "email.send", { emailId: "soon" }, ago(-5));
    await enqueue(db, "email.send", { emailId: "just due" }, ago(9));
    await enqueue(db, "storage.remove", { key: "nobody waits for this" }, { ...ago(500), background: true });
    expect(await workerKeepsUp()).toBe(true);
    await enqueue(db, "email.send", { emailId: "late" }, ago(11));
    expect(await workerKeepsUp()).toBe(false);
  });

  it("is not mistaken for a slicer with a long line in front of it", async () => {
    for (const id of ["a", "b", "c"]) await enqueue(db, "slice.run", { sliceId: id }, ago(30));
    expect(await workerKeepsUp()).toBe(false);
    const job = await claim("test"); // it is on the first one
    expect(await workerKeepsUp()).toBe(true);
    await markDone(job!); // and between two of them
    expect(await workerKeepsUp()).toBe(true);
    await db.update(schema.jobs).set({ finishedAt: ago(11).runAt }).where(eq(schema.jobs.id, job!.id));
    expect(await workerKeepsUp()).toBe(false);
  });
});

describe("losing the database", () => {
  it("carries on with new connections, instead of stopping the whole worker", async () => {
    await enqueue(db, "email.send", { emailId: "a" });
    await Promise.all([1, 2, 3].map(() => db.execute(sql`select pg_sleep(0.05)`)));
    expect(await dropConnections()).toBeGreaterThanOrEqual(3);
    await sleep(100);
    expect(await taken()).toBe("email.send");
  });

  it("loses only the work in hand when it happens in the middle of a transaction", async () => {
    const work = db.transaction(async (tx) => {
      await enqueue(tx, "email.send", { emailId: "a" });
      const { rows: [{ pid }] } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      await db.execute(sql`select pg_terminate_backend(${pid})`);
      await sleep(100);
      await tx.execute(sql`select 1`);
    });
    await expect(work).rejects.toThrow();
    expect(await taken()).toBeNull();
    expect(inUse()).toBe(0);
  });

  it("gives back a connection that turns out to be dead before the first statement", async () => {
    const c = (await pool().connect()) as pg.PoolClient & { connection: { stream: { destroy(): void } } };
    c.release();
    // The pool has not heard about this yet, so it still hands the same one out.
    c.connection.stream.destroy();
    await expect(db.transaction((tx) => tx.execute(sql`select 1`))).rejects.toThrow();
    await sleep(100);
    expect(inUse()).toBe(0);
  });
});

describe("a worker that disappears", () => {
  it("leaves its job for somebody else after 15 minutes, and not before", async () => {
    await enqueue(db, "email.send", { emailId: "a" });
    expect(await taken()).toBe("email.send");
    const started = (minutes: number) => db.update(schema.jobs).set({ lockedAt: new Date(Date.now() - minutes * 60_000) });
    await started(14);
    expect([await releaseStale(), await taken()]).toEqual([[], null]);
    await started(16);
    expect([await releaseStale(), await taken()]).toEqual([[], "email.send"]);
  });

  it("does not bring down one worker after another with the same job", async () => {
    await enqueue(db, "email.send", { emailId: "a" }, { maxAttempts: 2 });
    const died = async () => { expect(await taken()).toBe("email.send"); await db.update(schema.jobs).set({ lockedAt: new Date(Date.now() - 16 * 60_000) }); return (await releaseStale()).map((j) => [j.kind, j.status, j.lastError]); };
    expect([await died(), await died()]).toEqual([[], [["email.send", "dead", NEVER_ENDED]]]);
    expect(await taken()).toBeNull();
  });
});

describe("the order work is done in", () => {
  it("puts whatever somebody is waiting for first, however long the rest has waited", async () => {
    await enqueue(db, "slice.run", { sliceId: "a" }, { background: true, runAt: new Date(Date.now() - 60_000) });
    await enqueue(db, "email.send", { emailId: "b" }, { runAt: new Date(Date.now() - 1000) });
    await enqueue(db, "webhook.process", { eventId: "c" }, { runAt: new Date(Date.now() - 5000) });
    expect([await taken(), await taken(), await taken(), await taken()]).toEqual(["webhook.process", "email.send", "slice.run", null]);
  });

  it("keeps a lane free of slow work, and another free of work nobody is waiting for", async () => {
    const [ready, any, quick] = lanesFor(2);
    await enqueue(db, "slice.run", { sliceId: "a" });
    await enqueue(db, "slice.run", { sliceId: "b" }, { background: true });
    expect(await taken(quick)).toBeNull();
    expect(await taken(ready)).toBe("slice.run");
    expect(await taken(ready)).toBeNull();
    await enqueue(db, "data.tidy", {}, { background: true, runAt: new Date(Date.now() + 60_000) });
    expect(await taken(any)).toBe("slice.run");
    await enqueue(db, "slice.run", { sliceId: "c" });
    expect(await taken({ only: ["model.analyse"] })).toBeNull();
    expect(await taken({ only: ["slice.run"] })).toBe("slice.run");
  });

  it("moves a run made ahead of time to the front once a customer needs it", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), file = await upload(v, part, "bracket.stl");
    await drain();
    const [a] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, file.id));
    const run = { meshFileId: a.meshFileId!, modelId: "prusa-mk4s", materialId: "pla", quality: "standard", strength: "strong", supports: false, autoOrient: false } as const;
    const made = await ensureSlice(db, run, { background: true });
    const job = async () => (await db.select().from(schema.jobs).where(eq(schema.jobs.dedupeKey, `slice:${made!.id}`)))[0];
    expect(await job()).toMatchObject({ status: "queued", background: true });
    await ensureSlice(db, run, { background: true });
    expect((await job()).background).toBe(true);
    expect((await ensureSlice(db, run))!.id).toBe(made!.id);
    expect((await job()).background).toBe(false);
  });

  it("prices the homepage before the rest of the catalogue", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), files = await Promise.all([1, 2, 3].map((n) => upload(v, part, `part-${n}.stl`)));
    await drain();
    // Three listings of different sizes, so that each needs a run of its own.
    const strengths = ["display", "strong", "everyday"] as const, rank = [null, 2, 1];
    await db.insert(schema.designs).values(files.map((f, i) => ({ slug: `part-${i}`, title: `Part ${i}`, summary: "A part.", categoryId: "workshop", licenceId: "original", sourceId: "originals", sourceRef: `part-${i}`, creatorName: "Us", modelFileId: f.id, status: "published" as const, publishedAt: new Date(), defaultStrength: strengths[i], featuredRank: rank[i] })));
    expect(await sliceAhead()).toBe(3);
    const { rows } = await db.execute<{ strength: string; background: boolean }>(sql`select s.strength, j.background from jobs j join slices s on j.dedupe_key = 'slice:' || s.id where j.status = 'queued' order by j.run_at`);
    expect(rows).toEqual(["everyday", "strong", "display"].map((strength) => ({ strength, background: true })));
  });
});
