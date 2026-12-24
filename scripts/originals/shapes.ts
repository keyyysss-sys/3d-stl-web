import Module, { type CrossSection, type Manifold } from "manifold-3d";

export const w = await Module();
w.setup();
const { Manifold: M, CrossSection: C } = w;

export type { CrossSection, Manifold };
export type P = [number, number];
export const TAU = Math.PI * 2;

export const circle = (r: number, seg = 96) => C.circle(r, seg);
/** Either winding will do, so outlines can be written in whichever order reads best. */
export const poly = (pts: P[]) => C.nonZero([pts]);
export const roundRect = (x: number, y: number, r: number) => C.square([x - 2 * r, y - 2 * r], true).offset(r, "Round", 2, 48);
export const box = (x: number, y: number, z: number) => M.cube([x, y, z], false);
export const rod = (r: number, h: number, r2 = r, seg = 72) => M.cylinder(h, r, r2, seg);
export const up = (c: CrossSection, h: number, o: { twist?: number; top?: number; steps?: number } = {}) => M.extrude(c, h, o.steps ?? (o.twist || o.top ? 48 : 0), o.twist ?? 0, [o.top ?? 1, o.top ?? 1]);
export const all = (...m: Manifold[]) => M.union(m);
export const merge = (...c: CrossSection[]) => C.union(c);
export const spin = (c: CrossSection, seg = 180) => M.revolve(c, seg);

/** A line drawn with a round pen. Good for hooks, clips and numerals. */
export function stroke(pts: P[], width: number, closed = false): CrossSection {
  const dots = pts.map(([x, y]) => C.circle(width / 2, 40).translate([x, y]));
  const n = closed ? pts.length : pts.length - 1;
  return C.union(Array.from({ length: n }, (_, i) => C.hull([dots[i], dots[(i + 1) % pts.length]])));
}

/** A smooth curve through the given points. */
export function curve(pts: P[], per = 14): P[] {
  const out: P[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let k = 0; k < per; k++) {
      const t = k / per, f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  return [...out, pts.at(-1)!];
}

/** Outline whose radius changes as it goes round. */
export const wave = (r: (t: number) => number, n = 360) => poly(Array.from({ length: n }, (_, i) => { const t = (i / n) * TAU; return [r(t) * Math.cos(t), r(t) * Math.sin(t)] as P; }));

/** Hole for a countersunk screw, entering from the top face at height z. */
export const screw = (x: number, y: number, z: number, d = 4.5, head = 9) => all(rod(d / 2, z + 2).translate([0, 0, -1]), rod(d / 2, (head - d) / 2, head / 2).translate([0, 0, z - (head - d) / 2]), rod(head / 2, 2).translate([0, 0, z - 0.001])).translate([x, y, 0]);

/** Slab with a small chamfer top and bottom. The one underneath stops a squashed first layer from sticking out. */
export function chamfered(c: CrossSection, h: number, k: number, foot = 0.4): Manifold {
  const n = 6;
  const parts: Manifold[] = [up(c, h - k - foot).translate([0, 0, foot])];
  for (let i = 0; i < n; i++) {
    parts.push(up(c.offset(-(k * (i + 1)) / n, "Round", 2, 48), k / n + 0.01).translate([0, 0, h - k + (k * i) / n - 0.01]));
    if (foot) parts.push(up(c.offset(-(foot * (n - i)) / n, "Round", 2, 48), foot / n + 0.01).translate([0, 0, (foot * i) / n]));
  }
  return M.union(parts);
}

const DIGITS: Record<string, P[][]> = {
  "0": [curve([[0, 1.5], [0.15, 2.7], [0.8, 3], [1.45, 2.7], [1.6, 1.5], [1.45, 0.3], [0.8, 0], [0.15, 0.3], [0, 1.5]], 6)],
  "1": [[[0.3, 2.3], [1, 3], [1, 0]]],
  "2": [[...curve([[0.1, 2.3], [0.4, 2.9], [1, 3], [1.5, 2.5], [1.3, 1.7], [0, 0]], 6), [1.6, 0]]],
  "3": [curve([[0.1, 2.6], [0.8, 3], [1.5, 2.5], [1.2, 1.8], [0.7, 1.6]], 6), curve([[0.7, 1.6], [1.4, 1.3], [1.6, 0.8], [1.1, 0.1], [0.5, 0], [0, 0.5]], 6)],
  "4": [[[1.2, 0], [1.2, 3], [0, 0.9], [1.7, 0.9]]],
  "5": [[[1.5, 3], [0.3, 3], [0.15, 1.7], ...curve([[0.15, 1.7], [0.8, 1.95], [1.5, 1.5], [1.5, 0.6], [0.8, 0], [0, 0.4]], 6)]],
  "6": [curve([[1.3, 2.9], [0.4, 2.2], [0, 1], [0.4, 0.1], [1.2, 0.1], [1.6, 0.8], [1.2, 1.6], [0.4, 1.5], [0.05, 0.9]], 6)],
  "7": [[[0, 3], [1.6, 3], [0.6, 0]]],
  "8": [curve([[0.8, 1.6], [0.2, 2.2], [0.8, 3], [1.4, 2.2], [0.8, 1.6], [0.05, 0.8], [0.8, 0], [1.55, 0.8], [0.8, 1.6]], 6)],
  "9": [curve([[0.3, 0.1], [1.2, 0.8], [1.6, 2], [1.2, 2.9], [0.4, 2.9], [0, 2.2], [0.4, 1.4], [1.2, 1.5], [1.55, 2.1]], 6)],
  ".": [[[0.2, 0.05], [0.21, 0.05]]],
};
/** Numerals drawn with a single stroke, centred on the origin. */
export function numerals(s: string, height: number, pen: number): CrossSection {
  const k = height / 3;
  let x = 0;
  const parts: CrossSection[] = [];
  for (const ch of s) {
    for (const line of DIGITS[ch]) parts.push(stroke(line.map(([a, b]) => [(a + x) * k, b * k] as P), pen));
    x += ch === "." ? 0.9 : 2.3;
  }
  const c = C.union(parts), b = c.bounds();
  return c.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]);
}

/** Involute spur gear outline, 20 degree pressure angle. */
export function gear(module: number, teeth: number, backlash = 0.12): CrossSection {
  const rp = (module * teeth) / 2, rb = rp * Math.cos((20 * Math.PI) / 180), ra = rp + module, rf = rp - 1.25 * module;
  const inv = (a: number) => Math.tan(a) - a;
  const at = (r: number) => Math.acos(Math.min(1, rb / r));
  const half = Math.PI / (2 * teeth) - backlash / (2 * rp) + inv(at(rp));
  const pts: P[] = [];
  const polar = (r: number, t: number): P => [r * Math.cos(t), r * Math.sin(t)];
  for (let i = 0; i < teeth; i++) {
    const c = (i / teeth) * TAU, r0 = Math.max(rb, rf), n = 9;
    const flank = Array.from({ length: n }, (_, k) => { const r = r0 + ((ra - r0) * k) / (n - 1); return [r, half - inv(at(r))] as const; });
    pts.push(polar(rf, c - half), ...flank.map(([r, t]) => polar(r, c - t)), ...flank.toReversed().map(([r, t]) => polar(r, c + t)), polar(rf, c + half));
    const next = c + TAU / teeth;
    for (let k = 1; k < 4; k++) pts.push(polar(rf, c + half + ((next - half - (c + half)) * k) / 4));
  }
  // A little rounding in the roots keeps teeth from snapping where they meet the rim.
  return poly(pts).offset(-0.25, "Round", 2, 24).offset(0.5, "Round", 2, 24).offset(-0.25, "Round", 2, 24);
}

/** Binary STL sitting on z = 0 and centred, which is how a slicer wants it. */
export function toStl(m: Manifold, name: string): Buffer {
  const b = m.boundingBox();
  const mesh = m.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]).getMesh();
  const { numProp, vertProperties: v, triVerts: t } = mesh, n = t.length / 3;
  const out = Buffer.alloc(84 + n * 50);
  out.write(name.slice(0, 79), 0, "latin1");
  out.writeUInt32LE(n, 80);
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => { const j = t[i * 3 + k] * numProp; return [v[j], v[j + 1], v[j + 2]]; });
    const [a, c] = [p[1].map((x, k) => x - p[0][k]), p[2].map((x, k) => x - p[0][k])];
    const nrm = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
    const len = Math.hypot(...nrm) || 1;
    [...nrm.map((x) => x / len), ...p.flat()].forEach((x, k) => out.writeFloatLE(x, 84 + i * 50 + k * 4));
  }
  return out;
}
