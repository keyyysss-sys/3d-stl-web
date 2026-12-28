import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema, type Conn } from "../db";
import { getFile, storeDerived } from "../files/service";
import { enqueue, hurry, soon } from "../jobs/queue";
import { storage } from "../storage";
import { NOZZLE_MM } from "./manifest";
import { overridesFor, runOrca, SliceRejected, SlicerCrashed } from "./orca";

export type Slice = typeof schema.slices.$inferSelect;
export type SliceConfig = {
  meshFileId: string;
  modelId: string;
  materialId: string;
  quality: "fast" | "standard" | "fine";
  strength: "display" | "everyday" | "strong";
  supports: boolean;
  autoOrient: boolean;
};

const P = schema.slicerProfiles;

/** The three current profiles for a setup, or null if we have never verified one. */
export async function profilesFor(conn: Conn, c: Pick<SliceConfig, "modelId" | "materialId" | "quality">) {
  const rows = await conn.select({ id: P.id, kind: P.kind, sha256: P.sha256, quality: P.quality, materialId: P.materialId }).from(P)
    .where(and(eq(P.modelId, c.modelId), eq(P.nozzleMm, NOZZLE_MM), eq(P.isCurrent, true)));
  const machine = rows.find((r) => r.kind === "machine");
  const process = rows.find((r) => r.kind === "process" && r.quality === c.quality);
  const filament = rows.find((r) => r.kind === "filament" && r.materialId === c.materialId);
  return machine && process && filament ? { machine, process, filament } : null;
}

/**
 * Finds the slice for this exact part and setup, or queues it. The key covers the mesh and all three
 * profiles by content, so a changed profile can never reuse an old result.
 */
export async function ensureSlice(conn: Conn, c: SliceConfig, o: { /** Nobody is waiting. */ background?: boolean; /** Only to compare with, so after every price that somebody waits for. */ compare?: boolean; /** Stands for the address of whoever is asking. */ from?: string } = {}): Promise<Slice | null> {
  const [profiles, mesh] = [await profilesFor(conn, c), await getFile(c.meshFileId, conn)];
  if (!profiles || !mesh?.sha256) return null;
  const settings = overridesFor({ strength: c.strength, supports: c.supports });
  const key = createHash("sha256").update([mesh.sha256, profiles.machine.sha256, profiles.process.sha256, profiles.filament.sha256, JSON.stringify(settings), c.autoOrient].join("|")).digest("hex");
  const [found] = await conn.select().from(schema.slices).where(eq(schema.slices.key, key));
  if (found) {
    if (found.status === "queued" && o.compare) await soon(conn, [`slice:${found.id}`]);
    else if (found.status === "queued" && !o.background) await hurry(conn, `slice:${found.id}`, o.from);
    return found;
  }
  const [created] = await conn.insert(schema.slices).values({
    key, meshSha256: mesh.sha256, meshFileId: mesh.id, machineProfileId: profiles.machine.id, processProfileId: profiles.process.id, filamentProfileId: profiles.filament.id,
    strength: c.strength, supports: c.supports, autoOrient: c.autoOrient, settings,
  }).onConflictDoNothing().returning();
  if (created) await enqueue(conn, "slice.run", { sliceId: created.id, from: o.from }, { dedupeKey: `slice:${created.id}`, maxAttempts: 3, background: o.background, soon: o.compare });
  return created ?? (await conn.select().from(schema.slices).where(eq(schema.slices.key, key)))[0];
}

/** Worker side: run the slicer and record exactly what it said. */
export async function runSlice(sliceId: string): Promise<void> {
  const [slice] = await db.select().from(schema.slices).where(eq(schema.slices.id, sliceId));
  if (!slice || slice.status === "done") return;
  await db.update(schema.slices).set({ status: "running", startedAt: new Date() }).where(eq(schema.slices.id, sliceId));
  const profiles = await db.select({ id: P.id, content: P.content }).from(P).where(inArray(P.id, [slice.machineProfileId, slice.processProfileId, slice.filamentProfileId]));
  const content = (id: string) => profiles.find((p) => p.id === id)!.content;
  const mesh = await getFile(slice.meshFileId);
  try {
    const job = {
      stl: await storage().get(mesh!.storageKey), machine: content(slice.machineProfileId), process: content(slice.processProfileId), filament: content(slice.filamentProfileId),
      strength: slice.strength, supports: slice.supports, autoOrient: slice.autoOrient,
    };
    const r = await runOrca(job).catch((e) => {
      // OrcaSlicer can build supports in two ways, and a part that crashes one is often fine with the other. What was used is saved with the result.
      if (!(e instanceof SlicerCrashed) || !slice.supports) throw e;
      return runOrca({ ...job, overrides: { support_type: String(job.process.support_type).startsWith("tree") ? "normal(auto)" : "tree(auto)" } });
    });
    // The maker downloads this project, so they print exactly what was quoted.
    const project = await storeDerived({ data: r.project, filename: "print-job.3mf", contentType: "model/3mf" });
    await db.update(schema.slices).set({
      status: "done", printSeconds: r.printSeconds, filamentGrams: r.filamentGrams, filamentMm: r.filamentMm, layers: r.layers, settings: r.settings,
      warnings: r.warnings, slicerVersion: r.slicerVersion, projectFileId: project.id, finishedAt: new Date(), error: null,
    }).where(eq(schema.slices.id, sliceId));
  } catch (e) {
    if (!(e instanceof SliceRejected)) throw e;
    await db.update(schema.slices).set({ status: "failed", error: e.message, finishedAt: new Date() }).where(eq(schema.slices.id, sliceId));
  }
}

/** Called when the job has used up its retries, so quotes stop waiting. */
export async function giveUpOnSlice(sliceId: string, message: string): Promise<void> {
  await db.update(schema.slices).set({ status: "failed", error: message, finishedAt: new Date() }).where(eq(schema.slices.id, sliceId));
}
