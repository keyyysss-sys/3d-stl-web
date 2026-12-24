import { strToU8, zipSync } from "fflate";

export type Tri = [number, number, number][];

/** Twelve outward-facing triangles for a box. */
export function boxTris(x: number, y: number, z: number, ox = 0, oy = 0, oz = 0): Tri[] {
  const p = (i: number): [number, number, number] => [ox + (i & 1 ? x : 0), oy + (i & 2 ? y : 0), oz + (i & 4 ? z : 0)];
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return quads.flatMap(([a, b, c, d]) => [[p(a), p(b), p(c)], [p(a), p(c), p(d)]] as Tri[]);
}

export function binaryStl(tris: Tri[]): Buffer {
  const b = Buffer.alloc(84 + tris.length * 50);
  b.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => t.flat().forEach((v, k) => b.writeFloatLE(v, 84 + i * 50 + 12 + k * 4)));
  return b;
}

export const asciiStl = (tris: Tri[]) =>
  Buffer.from(`solid box\n${tris.map((t) => `facet normal 0 0 0\nouter loop\n${t.map((v) => `vertex ${v.join(" ")}`).join("\n")}\nendloop\nendfacet`).join("\n")}\nendsolid box\n`);

export const obj = (tris: Tri[]) =>
  Buffer.from([...tris.flat().map((v) => `v ${v.join(" ")}`), ...tris.map((_, i) => `f ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}`)].join("\n"));

export function threeMf(tris: Tri[], unit = "millimeter", transform = ""): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${tris.flat().map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join("")}</vertices><triangles>${tris.map((_, i) => `<triangle v1="${i * 3}" v2="${i * 3 + 1}" v3="${i * 3 + 2}"/>`).join("")}</triangles></mesh></object></resources><build><item objectid="1"${transform && ` transform="${transform}"`}/></build></model>`;
  return Buffer.from(zipSync({ "3D/3dmodel.model": strToU8(xml), "[Content_Types].xml": strToU8("<Types/>") }));
}

/** A box as a STEP AP214 solid, written out by hand so the test needs no CAD package. */
export function stepBox(x: number, y: number, z: number): Buffer {
  let n = 0;
  const lines: string[] = [];
  const add = (s: string) => { lines.push(`#${++n}=${s};`); return `#${n}`; };
  const pt = (c: number[]) => add(`CARTESIAN_POINT('',(${c.map((v) => v.toFixed(6)).join(",")}))`);
  const dir = (c: number[]) => add(`DIRECTION('',(${c.map((v) => v.toFixed(1)).join(",")}))`);
  const corner = (i: number) => [i & 1 ? x : 0, i & 2 ? y : 0, i & 4 ? z : 0];
  const verts = Array.from({ length: 8 }, (_, i) => add(`VERTEX_POINT('',${pt(corner(i))})`));
  const edges = new Map<string, string>();
  const edge = (a: number, b: number) => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const key = `${lo}-${hi}`;
    if (!edges.has(key)) {
      const d = corner(hi).map((v, i) => v - corner(lo)[i]);
      const len = Math.hypot(...d);
      const line = add(`LINE('',${pt(corner(lo))},${add(`VECTOR('',${dir(d.map((v) => v / len))},1.)`)})`);
      edges.set(key, add(`EDGE_CURVE('',${verts[lo]},${verts[hi]},${line},.T.)`));
    }
    return add(`ORIENTED_EDGE('',*,*,${edges.get(key)},${a < b ? ".T." : ".F."})`);
  };
  const faces = [
    { loop: [0, 2, 3, 1], n: [0, 0, -1], u: [1, 0, 0] }, { loop: [4, 5, 7, 6], n: [0, 0, 1], u: [1, 0, 0] },
    { loop: [0, 1, 5, 4], n: [0, -1, 0], u: [1, 0, 0] }, { loop: [2, 6, 7, 3], n: [0, 1, 0], u: [1, 0, 0] },
    { loop: [0, 4, 6, 2], n: [-1, 0, 0], u: [0, 1, 0] }, { loop: [1, 3, 7, 5], n: [1, 0, 0], u: [0, 1, 0] },
  ].map(({ loop, n: nn, u }) => {
    const oe = loop.map((a, i) => edge(a, loop[(i + 1) % 4]));
    const bound = add(`FACE_OUTER_BOUND('',${add(`EDGE_LOOP('',(${oe.join(",")}))`)},.T.)`);
    const plane = add(`PLANE('',${add(`AXIS2_PLACEMENT_3D('',${pt(corner(loop[0]))},${dir(nn)},${dir(u)})`)})`);
    return add(`ADVANCED_FACE('',(${bound}),${plane},.T.)`);
  });
  const solid = add(`MANIFOLD_SOLID_BREP('box',${add(`CLOSED_SHELL('',(${faces.join(",")}))`)})`);
  const mm = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
  const rad = add("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
  const sr = add("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
  const unc = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),${mm},'distance_accuracy_value','')`);
  const ctx = add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr}))REPRESENTATION_CONTEXT('',''))`);
  const origin = add(`AXIS2_PLACEMENT_3D('',${pt([0, 0, 0])},${dir([0, 0, 1])},${dir([1, 0, 0])})`);
  const rep = add(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${origin},${solid}),${ctx})`);
  const app = add("APPLICATION_CONTEXT('automotive design')");
  const prod = add(`PRODUCT('box','box','',(${add(`PRODUCT_CONTEXT('',${app},'mechanical')`)}))`);
  const def = add(`PRODUCT_DEFINITION('design','',${add(`PRODUCT_DEFINITION_FORMATION('','',${prod})`)},${add(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`)})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(${add(`PRODUCT_DEFINITION_SHAPE('','',${def})`)},${rep})`);
  return Buffer.from(`ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('box','',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n${lines.join("\n")}\nENDSEC;\nEND-ISO-10303-21;\n`);
}
