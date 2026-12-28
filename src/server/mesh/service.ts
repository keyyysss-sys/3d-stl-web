import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { capped } from "../capped";
import { db, schema } from "../db";
import { env } from "../env";
import { getFile, storeDerived } from "../files/service";
import { storage } from "../storage";
import { describeIssues } from "./analyse";
import type { MeshReport } from "./types";

const TIMEOUT_MS = 90_000;

type ChildResult = { report: MeshReport } | { rejected: { code: string; message: string } };

/** The built worker ships a compiled child next to it, and the tests bring one of their own. In development the source runs through tsx. */
function childCommand(): string[] {
  const own = process.env.ANALYSE_CHILD, built = own ?? join(process.cwd(), "dist", "analyse-child.js");
  return (own || process.env.NODE_ENV === "production") && existsSync(built) ? [built] : ["--import", "tsx", join(process.cwd(), "worker", "analyse-child.ts")];
}

function runChild(input: string, format: string, output: string): Promise<ChildResult> {
  return new Promise((resolve, reject) => {
    execFile(...capped(process.execPath, [`--max-old-space-size=${Math.floor(env().FILE_MEMORY_MB * 0.8)}`, ...childCommand(), input, format, output]), {
      timeout: TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: 1024 * 1024,
      env: { PATH: process.env.PATH ?? "", NODE_ENV: process.env.NODE_ENV } as NodeJS.ProcessEnv,
    }, (err, stdout, stderr) => {
      if (err?.killed) return resolve({ rejected: { code: "too_complex", message: "This model is too detailed for us to check automatically. A maker can still quote for it by hand." } });
      if (err) return reject(new Error(`Analysis failed: ${stderr.slice(-400) || err.message}`));
      resolve(JSON.parse(stdout.trim().split("\n").pop()!) as ChildResult);
    });
  });
}

/** The biggest part any listed printer can take, along each sorted side. */
export async function largestBuild(): Promise<[number, number, number]> {
  const [r] = await db.select({ x: sql<number>`max(${schema.printerModels.usableX})`, y: sql<number>`max(${schema.printerModels.usableY})`, z: sql<number>`max(${schema.printerModels.usableZ})` }).from(schema.printerModels);
  return [Number(r.x), Number(r.y), Number(r.z)];
}

/** Measures a model and stores a clean copy that everything after this uses. */
export async function analyseFile(fileId: string): Promise<void> {
  const file = await getFile(fileId);
  const [analysis] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, fileId));
  if (!file || !analysis || analysis.status === "ready") return;
  await db.update(schema.modelAnalyses).set({ status: "running" }).where(eq(schema.modelAnalyses.fileId, fileId));
  const dir = await mkdtemp(join(tmpdir(), "mesh-"));
  try {
    const input = join(dir, `in.${analysis.format}`), output = join(dir, "out.stl");
    await writeFile(input, await storage().get(file.storageKey));
    const result = await runChild(input, analysis.format, output);
    if ("rejected" in result) {
      await db.update(schema.modelAnalyses).set({ status: "failed", error: result.rejected.message }).where(eq(schema.modelAnalyses.fileId, fileId));
      return;
    }
    const r = result.report;
    const mesh = await storeDerived({ data: await readFile(output), filename: "mesh.stl", contentType: "model/stl", ownerId: file.ownerId });
    await db.update(schema.modelAnalyses).set({
      status: "ready", triangles: r.triangles, sizeX: r.size[0], sizeY: r.size[1], sizeZ: r.size[2], volumeMm3: r.volumeMm3, areaMm2: r.areaMm2,
      watertight: r.watertight, shells: r.shells, issues: describeIssues(r, await largestBuild()), meshFileId: mesh.id, error: null,
    }).where(eq(schema.modelAnalyses.fileId, fileId));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
