import { describe, expect, it } from "vitest";
import { analyseMesh, describeIssues, toBinaryStl } from "@/server/mesh/analyse";
import { readMesh } from "@/server/mesh/read";
import { formatFromName } from "@/server/mesh/types";
import { asciiStl, binaryStl, boxTris, obj, stepBox, threeMf } from "../shapes";

const box = boxTris(40, 30, 25);
const LARGEST: [number, number, number] = [256, 256, 256];

describe("reading model files", () => {
  it.each([
    ["binary STL", "stl", binaryStl(box)],
    ["ASCII STL", "stl", asciiStl(box)],
    ["OBJ", "obj", obj(box)],
    ["3MF", "3mf", threeMf(box)],
    ["STEP", "step", stepBox(40, 30, 25)],
  ] as const)("measures the same 40 × 30 × 25 box from %s", async (_n, format, data) => {
    const r = analyseMesh(await readMesh(data, format));
    expect(r.size.map((s) => Math.round(s * 1000) / 1000)).toEqual([40, 30, 25]);
    expect(r.volumeMm3).toBeCloseTo(30_000, 0);
    expect(r.areaMm2).toBeCloseTo(5_900, 0);
    expect(r).toMatchObject({ watertight: true, shells: 1, openEdges: 0, flipped: false });
  });

  it("reads an OBJ with tabs, and with a face that carries on over the next line", async () => {
    const plain = obj(box).toString();
    for (const text of [plain.replaceAll(" ", "\t"), plain.replaceAll("\n", "\r\n"), plain.replace(/^(f \S+ \S+) /gm, "$1 \\\n  "), plain.replace(/^/gm, "  ")]) {
      expect(analyseMesh(await readMesh(Buffer.from(text), "obj")).volumeMm3).toBeCloseTo(30_000, 0);
    }
  });

  it("converts 3MF units and applies the placement transform", async () => {
    const r = analyseMesh(await readMesh(threeMf(boxTris(4, 3, 2), "centimeter", "2 0 0 0 1 0 0 0 1 10 0 0"), "3mf"));
    expect(r.size.map((s) => Math.round(s * 100) / 100)).toEqual([80, 30, 20]);
  });

  it("refuses rubbish with a message a customer can act on", async () => {
    for (const [data, format] of [[Buffer.from("not a model at all"), "stl"], [binaryStl(box).subarray(0, 300), "stl"], [Buffer.from("PK nope"), "3mf"], [Buffer.from("v 1 2 3"), "obj"], [Buffer.from("ISO-10303-21; nonsense"), "step"]] as const) {
      await expect(readMesh(data, format)).rejects.toThrow(/export|no |not |damaged|empty/i);
    }
  });

  it("recognises formats by extension only when we can read them", () => {
    expect(["a.STL", "b.3mf", "c.obj", "d.stp", "e.STEP", "f.f3d", "g"].map(formatFromName)).toEqual(["stl", "3mf", "obj", "step", "step", null, null]);
  });
});

describe("checking geometry", () => {
  it("counts separate pieces", async () => {
    const r = analyseMesh(await readMesh(binaryStl([...box, ...boxTris(5, 5, 5, 60, 0, 0)]), "stl"));
    expect(r.shells).toBe(2);
    expect(describeIssues(r, LARGEST).map((i) => i.code)).toEqual(["multiple_parts"]);
  });

  it("spots a missing face and blocks automatic pricing", async () => {
    const r = analyseMesh(await readMesh(binaryStl(box.slice(2)), "stl"));
    expect(r.watertight).toBe(false);
    expect(describeIssues(r, LARGEST)).toEqual([expect.objectContaining({ code: "open_mesh", severity: "blocking" })]);
  });

  it("turns inside-out models the right way round", async () => {
    const inside = box.map(([a, b, c]) => [a, c, b] as typeof box[number]);
    const mesh = await readMesh(binaryStl(inside), "stl");
    const r = analyseMesh(mesh);
    expect(r.flipped).toBe(true);
    expect(analyseMesh(await readMesh(toBinaryStl(mesh, r.flipped), "stl")).flipped).toBe(false);
  });

  it("flags parts too big for any printer, whichever way they lie", async () => {
    const fits = analyseMesh(await readMesh(binaryStl(boxTris(20, 250, 20)), "stl"));
    const tooBig = analyseMesh(await readMesh(binaryStl(boxTris(20, 300, 20)), "stl"));
    expect(describeIssues(fits, LARGEST)).toEqual([]);
    expect(describeIssues(tooBig, LARGEST)[0]).toMatchObject({ code: "too_big", severity: "blocking" });
  });

  it("calls a sheet with no thickness flat, and nothing else", async () => {
    const sheet = boxTris(80, 50, 1).map((t) => t.map(([x, y]) => [x, y, 0]) as (typeof t));
    const said = async (tris: Parameters<typeof binaryStl>[0]) => describeIssues(analyseMesh(await readMesh(binaryStl(tris), "stl")), LARGEST).map((i) => i.code);
    expect(await said(sheet)).toEqual(["no_volume"]);
    expect(await said(boxTris(80, 50, 0.1))).toEqual([]);
    // Drawn in inches, and in metres: far too small, but still solid.
    expect(await said(boxTris(1.6, 0.9, 0.5))).toEqual(["tiny"]);
    expect(await said(boxTris(0.04, 0.02, 0.01))).toEqual(["tiny"]);
  });

  it("warns when a part is so small the units are probably wrong", async () => {
    const r = analyseMesh(await readMesh(binaryStl(boxTris(1.5, 1.2, 1)), "stl"));
    expect(describeIssues(r, LARGEST)[0].code).toBe("tiny");
  });
});
