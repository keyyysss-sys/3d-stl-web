import { describe, expect, it } from "vitest";
import { canPrint, fits, type PrinterFacts } from "@/server/matching/eligibility";

const plain = { needsEnclosure: false, needsFiltration: false, needsHardenedNozzle: false };
const asa = { needsEnclosure: true, needsFiltration: true, needsHardenedNozzle: false };
const cf = { needsEnclosure: false, needsFiltration: false, needsHardenedNozzle: true };
const need = { size: [100, 80, 40] as const, materialId: "pla", autoOrient: false };
const p1s: PrinterFacts = { usable: [256, 256, 250], support: "stock", requirement: null, nozzleHardened: false, hasEnclosure: true, hasFiltration: true, stocked: true };

describe("does it fit", () => {
  it("allows turning on the bed but not tipping over unless asked", () => {
    expect(fits([200, 240, 50], [250, 210, 220], false)).toBe(true);
    expect(fits([50, 50, 240], [250, 210, 220], false)).toBe(false);
    expect(fits([50, 50, 240], [250, 210, 220], true)).toBe(true);
  });
  it("keeps clear of the very edge", () => {
    expect(fits([256, 100, 20], [256, 256, 250], false)).toBe(false);
    expect(fits([254, 100, 20], [256, 256, 250], false)).toBe(true);
  });
});

describe("can this printer make it", () => {
  it("accepts a normal part on a normal printer", () => expect(canPrint(need, plain, p1s)).toEqual({ ok: true }));
  it.each([
    ["size", { ...need, size: [300, 80, 40] as const }, plain, p1s],
    ["material", need, plain, { ...p1s, support: null }],
    ["material", need, plain, { ...p1s, support: "not_supported" as const }],
    ["stock", need, plain, { ...p1s, stocked: false }],
    ["equipment", need, cf, { ...p1s, support: "needs_upgrade" as const }],
    ["equipment", need, asa, { ...p1s, hasEnclosure: false }],
    ["equipment", need, asa, { ...p1s, hasFiltration: false }],
  ])("refuses on %s", (code, n, rule, p) => expect(canPrint(n, rule, p)).toMatchObject({ ok: false, code }));
  it("accepts an upgraded printer once the upgrade is fitted", () => {
    expect(canPrint(need, cf, { ...p1s, support: "needs_upgrade", nozzleHardened: true })).toEqual({ ok: true });
  });
});
