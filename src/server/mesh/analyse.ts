import type { Mesh, MeshReport } from "./types";
import type { ModelIssue } from "../db/schema";

/** Weld vertices, then check every edge is shared by exactly two triangles, once each way. */
export function analyseMesh({ positions }: Mesh): MeshReport {
  const triCount = positions.length / 9;
  const vertCount = triCount * 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3;
    if (positions[i] < min[a]) min[a] = positions[i];
    if (positions[i] > max[a]) max[a] = positions[i];
  }
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as [number, number, number];

  // Weld to a grid fine enough for tiny parts and coarse enough to absorb float noise.
  const eps = Math.max(1e-5, Math.max(...size) * 1e-6);
  const cap = 1 << Math.ceil(Math.log2(vertCount * 2 + 16));
  const table = new Int32Array(cap).fill(-1);
  const qx = new Int32Array(vertCount), qy = new Int32Array(vertCount), qz = new Int32Array(vertCount);
  const vid = new Int32Array(vertCount);
  let unique = 0;
  for (let v = 0; v < vertCount; v++) {
    const x = Math.round((positions[v * 3] - min[0]) / eps);
    const y = Math.round((positions[v * 3 + 1] - min[1]) / eps);
    const z = Math.round((positions[v * 3 + 2] - min[2]) / eps);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (cap - 1);
    for (;;) {
      const e = table[h];
      if (e < 0) {
        table[h] = unique;
        qx[unique] = x;
        qy[unique] = y;
        qz[unique] = z;
        vid[v] = unique++;
        break;
      }
      if (qx[e] === x && qy[e] === y && qz[e] === z) {
        vid[v] = e;
        break;
      }
      h = (h + 1) & (cap - 1);
    }
  }

  const parent = new Int32Array(unique).map((_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };

  // Directed edge balance: +1 one way, -1 the other. Closed surfaces sum to zero on every edge.
  const ecap = 1 << Math.ceil(Math.log2(triCount * 3 * 2 + 16));
  const ea = new Int32Array(ecap).fill(-1), eb = new Int32Array(ecap);
  const bal = new Int16Array(ecap);
  let volume = 0, area = 0;
  for (let t = 0; t < triCount; t++) {
    const a = vid[t * 3], b = vid[t * 3 + 1], c = vid[t * 3 + 2];
    const o = t * 9;
    const ax = positions[o] - min[0], ay = positions[o + 1] - min[1], az = positions[o + 2] - min[2];
    const bx = positions[o + 3] - min[0], by = positions[o + 4] - min[1], bz = positions[o + 5] - min[2];
    const cx = positions[o + 6] - min[0], cy = positions[o + 7] - min[1], cz = positions[o + 8] - min[2];
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    if (a === b || b === c || a === c) continue; // collapsed by welding, contributes nothing
    parent[find(a)] = find(b);
    parent[find(b)] = find(c);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const lo = Math.min(p, q), hi = Math.max(p, q);
      let h = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b)) & (ecap - 1);
      while (ea[h] !== -1 && (ea[h] !== lo || eb[h] !== hi)) h = (h + 1) & (ecap - 1);
      ea[h] = lo;
      eb[h] = hi;
      bal[h] += p < q ? 1 : -1;
    }
  }
  let openEdges = 0;
  for (let i = 0; i < ecap; i++) if (bal[i] !== 0) openEdges++;
  const used = new Set<number>();
  for (let t = 0; t < triCount; t++) used.add(find(vid[t * 3]));

  return {
    triangles: triCount,
    size,
    volumeMm3: Math.abs(volume),
    areaMm2: area,
    watertight: openEdges === 0,
    shells: used.size,
    openEdges,
    flipped: volume < 0,
  };
}

/** Largest build volume on the platform is 256 mm; anything past this needs a person. */
export function describeIssues(r: MeshReport, largest: [number, number, number]): ModelIssue[] {
  const issues: ModelIssue[] = [];
  const sorted = [...r.size].sort((a, b) => b - a);
  const cap = [...largest].sort((a, b) => b - a);
  const longest = sorted[0];
  if (longest < 5) {
    issues.push({ code: "tiny", severity: "warning", message: `This part is only ${longest.toFixed(1)} mm long. If that looks wrong, the file was probably exported in inches or metres.` });
  }
  if (sorted.some((s, i) => s > cap[i])) {
    issues.push({ code: "too_big", severity: "blocking", message: `At ${fmt(r.size)} mm this is larger than any listed printer can make in one piece. A maker can quote for printing it in sections.` });
  }
  // Twice the volume over the surface is about how thick it is. A sheet with no thickness comes to nothing, however big or small it is drawn.
  if (2 * r.volumeMm3 <= longest * r.areaMm2 * 1e-5) {
    issues.push({ code: "no_volume", severity: "blocking", message: "This file is a flat surface with no thickness, so there is nothing to print." });
  } else if (!r.watertight) {
    const bad = r.openEdges / (r.triangles * 1.5);
    issues.push(
      bad > 0.02
        ? { code: "open_mesh", severity: "blocking", message: "The surface has large gaps, so the slicer cannot tell inside from outside. A designer can repair it, or a maker can quote by hand." }
        : { code: "small_gaps", severity: "info", message: "The surface has a few small gaps. The slicer repairs these, and the maker will check the result." },
    );
  }
  if (r.shells > 1) issues.push({ code: "multiple_parts", severity: "info", message: `This file contains ${r.shells} separate pieces. They are quoted and printed together.` });
  return issues;
}

export const fmt = (s: readonly number[]) => s.map((n) => (n >= 100 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, ""))).join(" × ");

/** Outward-facing binary STL sitting on the bed at the origin, so every slice starts from the same place. */
export function toBinaryStl({ positions }: Mesh, flipped: boolean): Buffer {
  const n = positions.length / 9;
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < positions.length; i++) if (positions[i] < min[i % 3]) min[i % 3] = positions[i];
  const buf = Buffer.alloc(84 + n * 50);
  buf.write("normalised, millimetres", 0, "latin1");
  buf.writeUInt32LE(n, 80);
  for (let t = 0, o = 84; t < n; t++, o += 50) {
    const v: number[] = [];
    for (const k of flipped ? [0, 2, 1] : [0, 1, 2]) for (let a = 0; a < 3; a++) v.push(positions[t * 9 + k * 3 + a] - min[a]);
    const ux = v[3] - v[0], uy = v[4] - v[1], uz = v[5] - v[2], wx = v[6] - v[0], wy = v[7] - v[1], wz = v[8] - v[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    [nx / l, ny / l, nz / l, ...v].forEach((f, i) => buf.writeFloatLE(f, o + i * 4));
  }
  return buf;
}
