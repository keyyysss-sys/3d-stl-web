/**
 * Slices the originals with the same profiles quotes use and saves the extrusion paths, so the catalogue
 * pictures are built from what a printer would really lay down. Pictures only: quotes never read these files.
 *
 *   npx tsx scripts/originals/toolpaths.ts <out-dir> [slug,slug] [fast|standard|fine] [--open] [display|everyday|strong]
 *
 * --open keeps inner walls and infill, for a picture of a part that is still being printed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { closeDb, db, schema } from "../../src/server/db";
import { runOrca } from "../../src/server/slicing/orca";
import { ORIGINALS } from "./models";
import { toStl } from "./shapes";

const [out, only, quality = "fast", open, strength] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const wanted = only && only !== "all" ? only.split(",") : ORIGINALS.map((o) => o.slug);

const P = schema.slicerProfiles;
const profile = async (kind: "machine" | "process" | "filament", extra?: Partial<{ quality: string; materialId: string }>) => {
  const rows = await db.select().from(P).where(and(eq(P.modelId, "bambu-p1s"), eq(P.kind, kind), eq(P.isCurrent, true)));
  return rows.find((r) => (!extra?.quality || r.quality === extra.quality) && (!extra?.materialId || r.materialId === extra.materialId))!.content;
};

const SKIP = /brim|skirt|support|prime tower|custom/i;
const INSIDE = /sparse infill|internal solid|internal bridge|gap infill/i;

type Path = { type: string; layer: number; z: number; w: number; h: number; pts: number[] };

/** Extrusion moves, grouped into unbroken runs of one feature type. */
function read(gcode: string): { paths: Path[]; layers: number } {
  const paths: Path[] = [];
  let x = 0, y = 0, z = 0, type = "", w = 0.42, h = 0.2, layer = 0, cur: Path | null = null;
  for (const line of gcode.split("\n")) {
    if (line[0] === ";") {
      let m;
      if ((m = /^; ?(?:FEATURE|TYPE): ?(.+)/.exec(line))) { type = m[1].trim(); cur = null; }
      else if ((m = /^; ?(?:LINE_WIDTH|WIDTH): ?([\d.]+)/.exec(line))) { w = +m[1]; cur = null; }
      else if ((m = /^; ?(?:LAYER_HEIGHT|HEIGHT): ?([\d.]+)/.exec(line))) { h = +m[1]; cur = null; }
      else if (/^; ?(CHANGE_LAYER|LAYER_CHANGE)/.test(line)) { layer++; cur = null; }
      continue;
    }
    if (!/^G[0123] /.test(line)) continue;
    if (/^G[23] /.test(line)) throw new Error("Arc moves found. Slice with arc fitting off.");
    const at = (k: string) => { const m = new RegExp(`${k}(-?[\\d.]+)`).exec(line); return m ? +m[1] : null; };
    const nx = at("X") ?? x, ny = at("Y") ?? y, nz = at("Z") ?? z, e = at("E");
    if (e !== null && e > 0 && (nx !== x || ny !== y) && layer > 0 && type && !SKIP.test(type) && (open || !INSIDE.test(type))) {
      if (!cur) paths.push((cur = { type, layer, z: nz, w, h, pts: [x, y] }));
      cur.pts.push(nx, ny);
    } else if (nx !== x || ny !== y || nz !== z) cur = null;
    [x, y, z] = [nx, ny, nz];
  }
  return { paths, layers: layer };
}

/** Drops points that do not change the line by more than a hundredth of a millimetre or so. */
function thin(p: number[], tol = 0.012): number[] {
  const n = p.length / 2, keep = new Uint8Array(n), stack = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay, bx, by] = [p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1]], len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [p[i * 2], p[i * 2 + 1]], t = len2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2));
      const d = Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const r: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) r.push(p[i * 2], p[i * 2 + 1]);
  return r;
}

const [machine, process_] = await Promise.all([profile("machine"), profile("process", { quality })]);
const queue = [...wanted];
const next = async (): Promise<void> => {
  const slug = queue.shift();
  if (!slug) return;
  const o = ORIGINALS.find((d) => d.slug === slug)!;
  const r = await runOrca({
    stl: toStl(o.build(), slug), machine, process: process_, filament: await profile("filament", { materialId: o.materialId }),
    strength: (strength as typeof o.strength) ?? o.strength, supports: false, autoOrient: false, overrides: { enable_arc_fitting: "0" },
  });
  const { paths, layers } = read(r.gcode);
  const flat: number[] = [], index = paths.map((p) => { const t = thin(p.pts), i = flat.length / 2; flat.push(...t); return [i, t.length / 2, p.layer, p.z, p.w, p.h, INSIDE.test(p.type) ? 1 : /top surface/i.test(p.type) ? 2 : 0]; });
  writeFileSync(join(out, `${slug}.f32`), Buffer.from(Float32Array.from(flat).buffer));
  writeFileSync(join(out, `${slug}.json`), JSON.stringify({ slug, filament: o.filament, field: o.field, layers, printSeconds: r.printSeconds, grams: r.filamentGrams, quality, warnings: r.warnings, index }));
  console.log(slug.padEnd(20), `${layers} layers, ${paths.length} runs, ${flat.length / 2} points, ${(r.printSeconds / 3600).toFixed(1)} h, ${r.filamentGrams.toFixed(0)} g`, r.warnings.join(" | "));
  return next();
};
await Promise.all([next(), next(), next()]);
await closeDb();
