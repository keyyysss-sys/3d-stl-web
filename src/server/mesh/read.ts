import { strFromU8, unzipSync } from "fflate";
import { MeshError, type Mesh, type ModelFormat } from "./types";

export const MAX_TRIANGLES = 3_000_000;
/** Below the longest text that Node can hold, which is 512 MB. */
const MAX_UNZIPPED = 500 * 1024 * 1024;

export async function readMesh(data: Uint8Array, format: ModelFormat): Promise<Mesh> {
  const mesh =
    format === "stl" ? readStl(data) : format === "obj" ? readObj(data) : format === "3mf" ? read3mf(data) : await readStep(data);
  const n = mesh.positions.length / 9;
  if (n < 4) throw new MeshError("empty", "There is no solid shape in this file.");
  if (n > MAX_TRIANGLES) throw new MeshError("too_detailed", `This model has ${n.toLocaleString("en-AU")} triangles. The limit is ${MAX_TRIANGLES.toLocaleString("en-AU")}. Export it at a lower resolution and try again.`);
  for (let i = 0; i < mesh.positions.length; i++) {
    if (!Number.isFinite(mesh.positions[i])) throw new MeshError("corrupt", "This file contains invalid coordinates and cannot be read.");
  }
  return mesh;
}

function readStl(data: Uint8Array): Mesh {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.byteLength >= 84) {
    const count = view.getUint32(80, true);
    // Trust the size arithmetic, not the word "solid": many binary files start with it.
    if (84 + count * 50 === data.byteLength || (84 + count * 50 < data.byteLength && !looksAscii(data))) {
      if (count > MAX_TRIANGLES) throw new MeshError("too_detailed", `This model has ${count.toLocaleString("en-AU")} triangles. The limit is ${MAX_TRIANGLES.toLocaleString("en-AU")}.`);
      const out = new Float32Array(count * 9);
      for (let t = 0, o = 84; t < count; t++, o += 50) {
        for (let k = 0; k < 9; k++) out[t * 9 + k] = view.getFloat32(o + 12 + k * 4, true);
      }
      return { positions: out };
    }
  }
  if (!looksAscii(data)) throw new MeshError("corrupt", "This does not look like a complete STL file. Try exporting it again.");
  const text = new TextDecoder().decode(data);
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
  const nums: number[] = [];
  for (let m = re.exec(text); m; m = re.exec(text)) {
    nums.push(+m[1], +m[2], +m[3]);
    if (nums.length > MAX_TRIANGLES * 9) throw new MeshError("too_detailed", "This model has too many triangles.");
  }
  if (nums.length === 0 || nums.length % 9 !== 0) throw new MeshError("corrupt", "This does not look like a complete STL file. Try exporting it again.");
  return { positions: Float32Array.from(nums) };
}

function looksAscii(data: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(data.subarray(0, 512)).trimStart();
  return head.startsWith("solid") && /facet|endsolid/.test(new TextDecoder("latin1").decode(data.subarray(0, 4096)));
}

function readObj(data: Uint8Array): Mesh {
  const verts: number[] = [];
  const out: number[] = [];
  // A backslash at the end of a line means that it carries on over the next one.
  for (const raw of new TextDecoder().decode(data).replace(/\\\r?\n/g, " ").split("\n")) {
    const line = raw.trim();
    if (/^v\s/.test(line)) {
      const p = line.split(/\s+/);
      verts.push(+p[1], +p[2], +p[3]);
    } else if (/^f\s/.test(line)) {
      const idx = line
        .split(/\s+/)
        .slice(1)
        .map((s) => {
          const i = parseInt(s, 10);
          return i < 0 ? verts.length / 3 + i : i - 1;
        });
      for (let k = 1; k + 1 < idx.length; k++) {
        for (const i of [idx[0], idx[k], idx[k + 1]]) {
          if (!(i >= 0 && i * 3 + 2 < verts.length)) throw new MeshError("corrupt", "This OBJ file refers to points it does not contain.");
          out.push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]);
        }
      }
      if (out.length > MAX_TRIANGLES * 9) throw new MeshError("too_detailed", "This model has too many triangles.");
    }
  }
  return { positions: Float32Array.from(out) };
}

type Mat = number[]; // 3MF row-major 4x3
const IDENTITY: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseMat = (s: string | undefined): Mat => {
  if (!s) return IDENTITY;
  const m = s.trim().split(/\s+/).map(Number);
  return m.length === 12 && m.every(Number.isFinite) ? m : IDENTITY;
};
/** a applied first, then b. */
const mul = (a: Mat, b: Mat): Mat => {
  const r: Mat = [];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i === 3 ? b[9 + j] : 0);
    }
  }
  return r;
};
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${name}="([^"]*)"`).exec(tag)?.[1];

const UNIT_MM: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

function read3mf(data: Uint8Array): Mesh {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (f) => {
        if (!f.name.toLowerCase().endsWith(".model")) return false;
        total += f.originalSize;
        if (total > MAX_UNZIPPED) throw new MeshError("too_large", "This 3MF unpacks to more than we can process.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof MeshError) throw e;
    throw new MeshError("corrupt", "This 3MF file is damaged. Try exporting it again.");
  }
  type Obj = { tris: Float32Array | null; parts: { path: string; id: string; mat: Mat }[] };
  const objects = new Map<string, Obj>();
  const norm = (p: string) => p.replace(/^\//, "").toLowerCase();
  let root = Object.keys(files).find((n) => /^3d\/3dmodel\.model$/i.test(n)) ?? Object.keys(files)[0];
  if (!root) throw new MeshError("corrupt", "This 3MF file has no model in it.");
  let unit = 1;
  const build: { path: string; id: string; mat: Mat }[] = [];
  for (const [name, bytes] of Object.entries(files)) {
    const xml = strFromU8(bytes);
    const isRoot = name === root;
    if (isRoot) unit = UNIT_MM[attr(/<model[^>]*>/.exec(xml)?.[0] ?? "", "unit") ?? "millimeter"] ?? 1;
    const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
    for (let m = objRe.exec(xml); m; m = objRe.exec(xml)) {
      const oid = attr(m[1], "id");
      if (!oid || attr(m[1], "type") === "support") continue;
      const body = m[2];
      const vs: number[] = [];
      const vRe = /<vertex\b([^>]*)\/?>/g;
      for (let v = vRe.exec(body); v; v = vRe.exec(body)) vs.push(+(attr(v[1], "x") ?? NaN), +(attr(v[1], "y") ?? NaN), +(attr(v[1], "z") ?? NaN));
      const ts: number[] = [];
      const tRe = /<triangle\b([^>]*)\/?>/g;
      for (let t = tRe.exec(body); t; t = tRe.exec(body)) {
        for (const a of ["v1", "v2", "v3"]) {
          const i = Number(attr(t[1], a));
          if (!(i >= 0 && i * 3 + 2 < vs.length)) throw new MeshError("corrupt", "This 3MF file refers to points it does not contain.");
          ts.push(vs[i * 3], vs[i * 3 + 1], vs[i * 3 + 2]);
        }
        if (ts.length > MAX_TRIANGLES * 9) throw new MeshError("too_detailed", "This model has too many triangles.");
      }
      const parts: Obj["parts"] = [];
      const cRe = /<component\b([^>]*)\/?>/g;
      for (let c = cRe.exec(body); c; c = cRe.exec(body)) {
        parts.push({ path: norm(attr(c[1], "path") ?? name), id: attr(c[1], "objectid") ?? "", mat: parseMat(attr(c[1], "transform")) });
      }
      objects.set(`${norm(name)}#${oid}`, { tris: ts.length ? Float32Array.from(ts) : null, parts });
    }
    if (isRoot) {
      const iRe = /<item\b([^>]*)\/?>/g;
      const b = /<build\b[^>]*>([\s\S]*?)<\/build>/.exec(xml)?.[1] ?? "";
      for (let i = iRe.exec(b); i; i = iRe.exec(b)) {
        build.push({ path: norm(attr(i[1], "path") ?? name), id: attr(i[1], "objectid") ?? "", mat: parseMat(attr(i[1], "transform")) });
      }
    }
  }
  root = norm(root);
  const out: number[] = [];
  const emit = (path: string, oid: string, mat: Mat, depth: number) => {
    const o = objects.get(`${path}#${oid}`);
    if (!o || depth > 8) return;
    if (o.tris) {
      if (out.length + o.tris.length > MAX_TRIANGLES * 9) throw new MeshError("too_detailed", "This model has too many triangles.");
      for (let i = 0; i < o.tris.length; i += 3) {
        const x = o.tris[i], y = o.tris[i + 1], z = o.tris[i + 2];
        out.push(
          (x * mat[0] + y * mat[3] + z * mat[6] + mat[9]) * unit,
          (x * mat[1] + y * mat[4] + z * mat[7] + mat[10]) * unit,
          (x * mat[2] + y * mat[5] + z * mat[8] + mat[11]) * unit,
        );
      }
    }
    for (const p of o.parts) emit(p.path, p.id, mul(p.mat, mat), depth + 1);
  };
  if (build.length) for (const b of build) emit(b.path, b.id, b.mat, 0);
  else for (const key of objects.keys()) if (key.startsWith(`${root}#`)) emit(root, key.split("#")[1], IDENTITY, 0);
  return { positions: Float32Array.from(out) };
}

async function readStep(data: Uint8Array): Promise<Mesh> {
  if (!new TextDecoder("latin1").decode(data.subarray(0, 256)).includes("ISO-10303-21")) throw new MeshError("corrupt", "This does not look like a STEP file.");
  const { default: init } = await import("occt-import-js");
  const occt = await init();
  const res = occt.ReadStepFile(data, { linearUnit: "millimeter", linearDeflectionType: "absolute_value", linearDeflection: 0.05, angularDeflection: 0.2 });
  if (!res.success || !res.meshes.length) throw new MeshError("corrupt", "We could not read this STEP file. Export it again, or upload an STL or 3MF.");
  let n = 0;
  for (const m of res.meshes) n += m.index.array.length;
  if (n / 3 > MAX_TRIANGLES) throw new MeshError("too_detailed", "This STEP file is too detailed to process automatically.");
  const out = new Float32Array(n * 3);
  let o = 0;
  for (const m of res.meshes) {
    const p = m.attributes.position.array;
    for (const i of m.index.array) {
      out[o++] = p[i * 3];
      out[o++] = p[i * 3 + 1];
      out[o++] = p[i * 3 + 2];
    }
  }
  return { positions: out };
}
