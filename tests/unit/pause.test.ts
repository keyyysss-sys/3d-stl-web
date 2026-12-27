import { expect, it } from "vitest";
import { pause } from "@/ui/pause";

it("asks quickly at first, then less and less often, and never less often than the page wanted", () => {
  expect([0, 5, 10].map((n) => pause(900, n))).toEqual([900, 900, 900]);
  expect([15, 25, 100].map((n) => Math.round(pause(900, n) / 100))).toEqual([33, 200, 200]);
  expect(pause(45_000, 50)).toBe(45_000);
});
