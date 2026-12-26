import { describe, expect, it } from "vitest";
import { addWorkdays, arrivalWindow, dispatchDay, isHoliday, localClock, readyDay, type MakerHours } from "@/server/delivery/calendar";
import { PACKING, parcelFor } from "@/server/delivery/parcel";

const maker: MakerHours = { state: "VIC", workdays: [1, 2, 3, 4, 5], cutoffHour: 12, handlingDays: 1, dailyPrintHours: 10 };
// Tuesday 2 February 2027, a week with no public holidays. Melbourne is UTC+11.
const tueMorning = new Date("2027-02-01T22:00:00Z");
const tueAfternoon = new Date("2027-02-02T03:00:00Z");

describe("local time", () => {
  it("knows each state's clock, including who has daylight saving", () => {
    const t = new Date("2027-01-15T13:30:00Z");
    expect(localClock(t, "NSW")).toEqual({ day: "2027-01-16", hour: 0 });
    expect(localClock(t, "QLD")).toEqual({ day: "2027-01-15", hour: 23 });
    expect(localClock(t, "WA")).toEqual({ day: "2027-01-15", hour: 21 });
  });
});

describe("public holidays", () => {
  it("covers national days and the ones only some states take", () => {
    for (const d of ["2027-01-01", "2027-01-26", "2027-03-26", "2027-03-29"]) expect(isHoliday(d, "NSW")).toBe(true);
    expect(isHoliday("2027-11-02", "VIC")).toBe(true); // Melbourne Cup
    expect(isHoliday("2027-11-02", "NSW")).toBe(false);
    expect(isHoliday("2027-03-01", "WA")).toBe(true); // Labour Day in WA
  });

  it("uses the substitute day when Christmas falls on a weekend", () => {
    expect(isHoliday("2027-12-27", "VIC")).toBe(true);
    expect(isHoliday("2027-12-28", "VIC")).toBe(true);
  });
});

describe("dispatch dates", () => {
  it("counts printing, then handling, on working days only", () => {
    expect(dispatchDay(tueMorning, maker, { queueHours: 0, printHours: 3 })).toEqual({ day: "2027-02-03", productionDays: 1 });
    expect(dispatchDay(tueMorning, maker, { queueHours: 12, printHours: 3 })).toEqual({ day: "2027-02-04", productionDays: 2 });
  });

  it("starts tomorrow once the maker's cut-off has passed", () => {
    expect(dispatchDay(tueAfternoon, maker, { queueHours: 0, printHours: 3 }).day).toBe("2027-02-04");
  });

  it("skips weekends and public holidays", () => {
    const thursdayBeforeEaster = new Date("2027-03-24T22:00:00Z");
    // Thursday prints. Friday to Monday are Easter. Tuesday packs.
    expect(dispatchDay(thursdayBeforeEaster, maker, { queueHours: 0, printHours: 2 }).day).toBe("2027-03-30");
  });

  it("respects makers who only work weekends", () => {
    const weekender = { ...maker, workdays: [0, 6] };
    expect(dispatchDay(tueMorning, weekender, { queueHours: 0, printHours: 5 }).day).toBe("2027-02-07");
  });

  it("uses a maker's own production time for hand-priced work", () => {
    expect(dispatchDay(tueMorning, maker, { productionDays: 5 })).toEqual({ day: "2027-02-09", productionDays: 5 });
  });

  it("waits for the slowest print in a parcel, and only makes prints on the same printer queue up", () => {
    const six = { queueHours: 0, printSeconds: 6 * 3600 };
    // Twelve hours on one printer is two of this maker's ten-hour days. Side by side it is one.
    expect(readyDay(tueMorning, maker, [{ printerId: "a", ...six }, { printerId: "a", ...six }])).toMatchObject({ day: "2027-02-04", productionDays: 2 });
    expect(readyDay(tueMorning, maker, [{ printerId: "a", ...six }, { printerId: "b", ...six }])).toMatchObject({ day: "2027-02-03", productionDays: 1 });
    // The busier printer decides: 31 hours is Tuesday to Friday, and Monday packs.
    expect(readyDay(tueMorning, maker, [{ printerId: "a", ...six }, { printerId: "b", ...six, queueHours: 25 }])).toMatchObject({ day: "2027-02-08", productionDays: 4, queueHours: 25 });
  });
});

describe("arrival window", () => {
  it("counts carrier days at the destination", () => {
    expect(arrivalWindow("2027-02-04", { min: 2, max: 5 }, "NSW")).toEqual({ from: "2027-02-08", to: "2027-02-11" });
  });
  it("allows for a holiday only the destination has", () => {
    expect(addWorkdays("2027-11-01", 1, "VIC")).toBe("2027-11-03");
    expect(addWorkdays("2027-11-01", 1, "NSW")).toBe("2027-11-02");
  });
});

describe("parcel size", () => {
  const one = (size: [number, number, number], grams: number, copies: number) => ({ size, grams, copies });
  it("adds packing to a single part", () => {
    expect(parcelFor([one([40, 30, 25], 12, 1)])).toEqual({ grams: 12 + PACKING.grams, lengthMm: 80, widthMm: 70, heightMm: 65 });
  });
  it("stacks copies instead of laying them end to end", () => {
    const p = parcelFor([one([100, 60, 10], 20, 8)]);
    expect(p.lengthMm).toBeLessThanOrEqual(160);
    expect(p.grams).toBe(280);
  });
  it("packs different prints side by side in one box, with one lot of padding", () => {
    // 100 x 60 x 10 on its flat side, and 80 x 50 x 30 on top of it.
    expect(parcelFor([one([100, 60, 10], 20, 1), one([30, 80, 50], 45, 1)])).toEqual({ grams: 65 + PACKING.grams, lengthMm: 140, widthMm: 100, heightMm: 80 });
  });
  it("does not depend on which print comes first", () => {
    const parts = [one([20, 20, 200], 30, 1), one([90, 90, 12], 40, 3), one([45, 30, 30], 9, 2)];
    expect(parcelFor(parts)).toEqual(parcelFor([...parts].reverse()));
  });
  it("is never smaller than the biggest thing in it", () => {
    expect(parcelFor([one([20, 20, 200], 30, 1), one([90, 90, 12], 40, 1)]).lengthMm).toBe(240);
  });
});
