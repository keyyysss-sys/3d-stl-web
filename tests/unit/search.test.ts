import { describe, expect, it } from "vitest";
import { routeQuery } from "@/server/search/route-query";

describe("search routing", () => {
  it.each([
    // The four examples from the brief, word for word.
    ["I need a replacement gear for my washing machine.", "fix"],
    ["I want somebody to design a custom phone mount.", "design"],
    ["I have an STL file and need someone nearby to print it.", "upload"],
    ["I want to recreate this broken plastic component.", "fix"],
    // Things people actually type.
    ["phone stand", "find"],
    ["cable clips for desk", "find"],
    ["dragon", "find"],
    ["planter pot", "find"],
    ["print my file", "upload"],
    ["how do i upload a 3mf", "upload"],
    ["got a step file for a bracket", "upload"],
    ["the handle on my fridge snapped off", "fix"],
    ["dishwasher rack wheel discontinued", "fix"],
    ["can someone draw up a bracket for me", "design"],
    ["I have an idea for a dog bowl holder", "design"],
    ["reverse engineer a car trim clip", "design"],
    ["cad designer in brisbane", "designer"],
    ["mechanical engineer", "designer"],
    ["industrial design student", "designer"],
    ["student desk organiser", "find"],
    ["3d printing service near me", "maker"],
    ["who can print petg near fremantle", "maker"],
    ["repair a broken stl file", "design"],
    ["", "find"],
  ])("%s → %s", (q, intent) => expect(routeQuery(q).intent).toBe(intent));

  it("keeps the useful words for searching the library", () => {
    expect(routeQuery("I need a replacement gear for my washing machine.").keywords).toBe("gear washing machine");
    expect(routeQuery("I want somebody to design a custom phone mount.").keywords).toBe("phone mount");
    expect(routeQuery("cable clips for desk").keywords).toBe("cable clips desk");
  });

  it("picks out a place but does not mistake a material or 'near me' for one", () => {
    expect(routeQuery("cad designer in brisbane").place).toBe("brisbane");
    expect(routeQuery("who can print petg near fremantle").place).toBe("fremantle");
    expect(routeQuery("someone in west end to print this").place).toBe("west end");
    expect(routeQuery("3d printing near me").place).toBeNull();
    expect(routeQuery("a bracket in petg").place).toBeNull();
  });

  it("suggests the right kind of designer", () => {
    expect(routeQuery("recreate this broken knob").specialisation).toBe("replacement");
    expect(routeQuery("I need engineering drawings for a frame").specialisation).toBe("drawings");
    expect(routeQuery("repair a broken stl file").specialisation).toBe("print-prep");
    expect(routeQuery("reverse engineer a car trim clip").specialisation).toBe("reverse");
  });

  it("copes with very long or hostile input quickly", () => {
    const t = performance.now();
    routeQuery("near ".repeat(20_000) + "someone ".repeat(5_000));
    expect(performance.now() - t).toBeLessThan(50);
  });
});
