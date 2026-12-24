import { describe, expect, it } from "vitest";
import { platformFee, priceManual, priceSliced, withShipping } from "@/server/quotes/pricing";

const rates = { hourlyRateCents: 400, setupFeeCents: 500, minimumJobCents: 0, pricePerKgCents: 4500 };
const post = { priceCents: 990, label: "Tracked parcel", source: "maker" as const };
const base = { grams: 11.9, printSeconds: 1309, quantity: 1, rates, shipping: post, feeBps: 1000, gstRegistered: false };

describe("pricing from slicer output", () => {
  it("shows lines that add up exactly to the total", () => {
    const p = priceSliced(base);
    expect(p).toMatchObject({ materialCents: 54, machineCents: 145, setupCents: 500, minimumTopUpCents: 0, itemsCents: 699, shippingCents: 990, totalCents: 1689 });
    expect(p.materialCents + p.machineCents + p.setupCents + p.minimumTopUpCents + p.shippingCents).toBe(p.totalCents);
  });

  it("takes commission on the work and none on postage, and never loses a cent", () => {
    const p = priceSliced(base);
    expect(p.platformFeeCents).toBe(70);
    expect(p.earningsCents + p.platformFeeCents).toBe(p.totalCents);
    expect(platformFee(0, 1000)).toBe(0);
  });

  it("charges setup once however many copies are ordered", () => {
    const p = priceSliced({ ...base, quantity: 10 });
    expect(p).toMatchObject({ setupCents: 500, materialCents: 536, machineCents: 1454, printSeconds: 13_090, grams: 119 });
  });

  it("can swap the postage without touching the work, the commission or the sums", () => {
    const p = priceSliced({ ...base, gstRegistered: true }), free = withShipping(p, { priceCents: 0, label: "Same parcel as lid", source: "maker" });
    expect(free).toMatchObject({ itemsCents: p.itemsCents, platformFeeCents: p.platformFeeCents, shippingCents: 0, shippingLabel: "Same parcel as lid", totalCents: p.itemsCents, earningsCents: p.itemsCents - p.platformFeeCents, gstIncludedCents: Math.round(p.itemsCents / 11) });
    expect(withShipping(free, post)).toEqual(p);
    expect(withShipping(priceSliced(base), post).gstIncludedCents).toBe(0);
  });

  it("tops up to the maker's minimum and shows it as its own line", () => {
    const p = priceSliced({ ...base, rates: { ...rates, minimumJobCents: 1500 } });
    expect(p.minimumTopUpCents).toBe(801);
    expect(p.itemsCents).toBe(1500);
  });

  it("reports GST only for registered makers, as one eleventh of the total", () => {
    expect(priceSliced(base).gstIncludedCents).toBe(0);
    expect(priceSliced({ ...base, gstRegistered: true }).gstIncludedCents).toBe(154);
  });

  it("refuses to price without real slicer figures", () => {
    expect(() => priceSliced({ ...base, printSeconds: 0 })).toThrow();
    expect(() => priceSliced({ ...base, grams: Number.NaN })).toThrow();
    expect(() => priceSliced({ ...base, quantity: 1.5 })).toThrow();
  });

  it("does not claim a print time for a price typed in by a maker", () => {
    expect(priceManual({ itemsCents: 4000, shipping: post, feeBps: 1000, gstRegistered: false })).toMatchObject({ printSeconds: 0, grams: 0, totalCents: 4990, platformFeeCents: 400 });
  });

  it("stays consistent across thousands of odd inputs", () => {
    for (let i = 1; i < 4000; i++) {
      const p = priceSliced({ grams: i * 0.137, printSeconds: i * 7 + 1, quantity: (i % 9) + 1, feeBps: (i * 13) % 5000, gstRegistered: i % 2 === 0, shipping: { ...post, priceCents: i % 2500 }, rates: { hourlyRateCents: i % 1200, setupFeeCents: i % 900, minimumJobCents: i % 3000, pricePerKgCents: 1000 + (i % 9000) } });
      expect(p.materialCents + p.machineCents + p.setupCents + p.minimumTopUpCents).toBe(p.itemsCents);
      expect(p.itemsCents + p.shippingCents).toBe(p.totalCents);
      expect(p.earningsCents + p.platformFeeCents).toBe(p.totalCents);
      expect(p.earningsCents).toBeGreaterThanOrEqual(p.shippingCents);
    }
  });
});
