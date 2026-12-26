import { describe, expect, it } from "vitest";
import { kindsFrom, lanesFor } from "@/server/jobs/lanes";

describe("what a worker takes on", () => {
  it("takes everything when the setting is empty, as it is in .env.example", () => {
    for (const s of [undefined, "", " ", " , "]) expect(kindsFrom(s)).toBeUndefined();
    expect(kindsFrom("slice.run, model.analyse")).toEqual(["slice.run", "model.analyse"]);
  });

  it("will not start with a kind of work that does not exist", () => expect(() => kindsFrom("slice.run,slicing")).toThrow(/does not exist: slicing/));

  it("adds a lane the slicer cannot block, and keeps one ready for customers", () => {
    const lanes = lanesFor(3);
    expect(lanes.map((l) => l.background)).toEqual([false, true, true, undefined]);
    expect(lanes[3].except).toContain("slice.run");
    // With one lane for slow work, it has to do all of it.
    expect(lanesFor(1).map((l) => l.background)).toEqual([true, undefined]);
  });

  it("adds no quick lane to a machine that only slices", () => {
    expect(lanesFor(2, ["slice.run", "model.analyse"])).toHaveLength(2);
    expect(lanesFor(2, ["slice.run", "email.send"])).toHaveLength(3);
  });
});
