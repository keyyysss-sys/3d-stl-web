/**
 * Flattens the printer, process and filament profiles named in the manifest from the pinned
 * OrcaSlicer release, and stores them in the database by content hash.
 *
 *   npm run profiles               fetches the tag from GitHub
 *   npm run profiles -- --fetch    only fetches it, for building the worker image
 *   npm run profiles -- --from DIR uses a checkout that is already there
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { and, eq, ne } from "drizzle-orm";
import { closeDb, db, schema } from "../src/server/db";
import { NOZZLE_MM, PROFILES, PROFILE_COMMIT, PROFILE_REPO, PROFILE_TAG, SLICER, SLICER_VERSION } from "../src/server/slicing/manifest";

type Json = Record<string, unknown>;
const git = (args: string[], cwd?: string) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

function checkout(): string {
  const i = process.argv.indexOf("--from");
  if (i > 0) return process.argv[i + 1];
  const dir = join(process.cwd(), ".data", `orca-${PROFILE_TAG}`);
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(join(process.cwd(), ".data"), { recursive: true });
    git(["clone", "-q", "--depth", "1", "--branch", PROFILE_TAG, "--filter=blob:none", "--sparse", PROFILE_REPO, dir]);
    const vendors = [...new Set(Object.values(PROFILES).map((p) => p.vendor)), "OrcaFilamentLibrary"];
    git(["sparse-checkout", "set", "--no-cone", ...vendors.map((v) => `/resources/profiles/${v}/*`)], dir);
  }
  return dir;
}

const dir = checkout();
// A checked-out tag has its commit written here, so this works on a machine without git.
const commit = readFileSync(join(dir, ".git/HEAD"), "utf8").trim();
if (commit !== PROFILE_COMMIT) throw new Error(`Expected OrcaSlicer ${PROFILE_COMMIT}, found ${commit}`);
if (process.argv.includes("--fetch")) process.exit(0);

const cache = new Map<string, Map<string, Json>>();
function vendorIndex(vendor: string): Map<string, Json> {
  let idx = cache.get(vendor);
  if (!idx) {
    idx = new Map();
    const root = join(dir, "resources/profiles", vendor);
    for (const f of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!f.endsWith(".json")) continue;
      try {
        const j = JSON.parse(readFileSync(join(root, f), "utf8")) as Json;
        if (typeof j.name === "string" && ["machine", "process", "filament"].includes(String(j.type))) idx.set(`${j.type}/${j.name}`, j);
      } catch {
        // A few files in the tree are templates, not profiles.
      }
    }
    cache.set(vendor, idx);
  }
  return idx;
}

function flatten(vendor: string, kind: string, name: string, depth = 0): Json {
  const key = `${kind}/${name}`;
  const own = vendorIndex(vendor).get(key) ?? vendorIndex("OrcaFilamentLibrary").get(key);
  if (!own) throw new Error(`Profile not found: ${vendor} ${key}`);
  if (depth > 12) throw new Error(`Inheritance loop at ${key}`);
  const { inherits, ...rest } = own;
  return typeof inherits === "string" && inherits ? { ...flatten(vendor, kind, inherits, depth + 1), ...rest } : rest;
}

const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Json)[k])}`).join(",")}}` : JSON.stringify(v);

let added = 0, kept = 0;
for (const [modelId, p] of Object.entries(PROFILES)) {
  const rows: { kind: "machine" | "process" | "filament"; name: string; quality?: "fast" | "standard" | "fine"; materialId?: string }[] = [
    { kind: "machine", name: p.machine },
    ...(["fast", "standard", "fine"] as const).map((q) => ({ kind: "process" as const, name: p.process[q], quality: q })),
    ...Object.entries(p.filament).map(([materialId, name]) => ({ kind: "filament" as const, name, materialId })),
  ];
  for (const r of rows) {
    const content = { ...flatten(p.vendor, r.kind, r.name), ...(r.kind === "machine" ? p.adapt?.machine : {}), name: r.name, from: "system" };
    const sha256 = createHash("sha256").update(stable(content)).digest("hex");
    await db.transaction(async (tx) => {
      const s = schema.slicerProfiles;
      const slot = and(
        eq(s.kind, r.kind), eq(s.modelId, modelId), eq(s.nozzleMm, NOZZLE_MM),
        r.quality ? eq(s.quality, r.quality) : undefined, r.materialId ? eq(s.materialId, r.materialId) : undefined,
      );
      const [same] = await tx.select({ id: s.id, isCurrent: s.isCurrent }).from(s).where(and(slot, eq(s.sha256, sha256), eq(s.name, r.name)));
      // Old rows stay, because past quotes point at them.
      await tx.update(s).set({ isCurrent: false }).where(and(slot, same ? ne(s.id, same.id) : undefined));
      if (same) {
        if (!same.isCurrent) await tx.update(s).set({ isCurrent: true }).where(eq(s.id, same.id));
        kept++;
      } else {
        await tx.insert(s).values({ kind: r.kind, modelId, nozzleMm: NOZZLE_MM, quality: r.quality, materialId: r.materialId, name: r.name, slicer: SLICER, slicerVersion: SLICER_VERSION, sha256, content });
        added++;
      }
    });
  }
}
console.log(`Slicer profiles: ${added} added, ${kept} unchanged, ${Object.keys(PROFILES).length} printers, ${SLICER} ${SLICER_VERSION}.`);
await closeDb();
