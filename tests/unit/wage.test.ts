import { describe, expect, it } from "vitest";
import { CASUAL_WAGE } from "@/config";
import { casualWage, perHour } from "@/lib/wage";

describe("what a price comes to an hour", () => {
  it("rounds down, and says nothing until there is something to work out", () => {
    expect(perHour(16_200, "4")).toBe(4050);
    expect(perHour(10_000, "3")).toBe(3333);
    expect(perHour(5_400, "1.5")).toBe(3600);
    for (const h of ["", "0", "-2", "abc"]) expect(perHour(16_200, h), h).toBeNull();
    expect(perHour(0, "4")).toBeNull();
  });

  it("stops showing the minimum wage once a new one applies, rather than showing an old one", () => {
    expect(casualWage(new Date("2026-12-26T00:00:00Z"))).toBe(CASUAL_WAGE.cents);
    // The last minute of 30 June 2027 in Sydney, and the first of 1 July.
    expect(casualWage(new Date("2027-06-30T13:59:00Z"))).toBe(CASUAL_WAGE.cents);
    expect(casualWage(new Date("2027-06-30T14:00:00Z"))).toBeNull();
  });
});
