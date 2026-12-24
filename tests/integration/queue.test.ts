import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { sliceAhead } from "@/server/catalogue/prices";
import { db, schema } from "@/server/db";
import { lanesFor } from "@/server/jobs/lanes";
import { claim, enqueue } from "@/server/jobs/queue";
import { ensureSlice } from "@/server/slicing/service";
import { openShop, part } from "./shop";
import { drain, maker, upload, visitor } from "./world";

openShop();
const taken = async (t?: Parameters<typeof claim>[1]) => (await claim("test", t))?.kind ?? null;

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
    await db.insert(schema.designs).values(files.map((f, i) => ({ slug: `part-${i}`, title: `Part ${i}`, summary: "A part.", categoryId: "workshop", licenceId: "original", sourceId: "originals", sourceRef: `part-${i}`, creatorName: "Us", modelFileId: f.id, status: "published" as const, defaultStrength: strengths[i], featuredRank: rank[i] })));
    expect(await sliceAhead()).toBe(3);
    const { rows } = await db.execute<{ strength: string; background: boolean }>(sql`select s.strength, j.background from jobs j join slices s on j.dedupe_key = 'slice:' || s.id where j.status = 'queued' order by j.run_at`);
    expect(rows).toEqual(["everyday", "strong", "display"].map((strength) => ({ strength, background: true })));
  });
});
