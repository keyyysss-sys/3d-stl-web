import { describe, expect, it } from "vitest";
import { asTitle, HOBBIES, HOBBY_IDS, intoText, MOST_HOBBIES } from "@/lib/hobbies";
import { MATS, matOf } from "@/lib/mats";
import { hobbiesIn } from "@/server/action";

describe("what people are into", () => {
  it("reads as the end of a sentence, and leaves out anything we no longer list", () => {
    expect(intoText(["gardening", "bikes", "fixing"])).toBe("gardening, bikes and fixing things");
    expect(intoText(["bikes", "music"])).toBe("bikes and music");
    // Names with an "and" of their own do not run into the next one.
    expect(intoText(["cameras", "craft"])).toBe("cameras, and sewing and craft");
    expect(intoText(["gardening", "rc", "fixing"])).toBe("gardening, drones and RC, and fixing things");
    expect(intoText(["knitting", "bikes"])).toBe("bikes");
    expect(intoText([])).toBe("");
    expect(HOBBIES.map(asTitle)).toEqual(expect.arrayContaining(["Bikes", "Drones and RC", "Tabletop games"]));
    expect(new Set(HOBBY_IDS).size).toBe(HOBBIES.length);
  });

  it("takes a few from our own list and nothing else", () => {
    const take = (v: unknown) => hobbiesIn().safeParse(v).success;
    expect(take([])).toBe(true);
    expect(take(HOBBY_IDS.slice(0, MOST_HOBBIES))).toBe(true);
    expect(take(HOBBY_IDS.slice(0, MOST_HOBBIES + 1))).toBe(false);
    for (const bad of [["guns"], ["<b>bikes</b>"], "bikes", [1]]) expect(take(bad), JSON.stringify(bad)).toBe(false);
  });
});

/** How far apart two colours are to the eye, the way WCAG 2 measures it. Small text needs 4.5. */
function contrast(a: number[], b: number[]) {
  const light = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
}

describe("the mats people pick", () => {
  it("can all be read in white and in the ink they are printed with", () => {
    for (const { name, hex, print } of MATS) {
      const mat = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(contrast(mat, [255, 255, 255]), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mat, print.split(" ").map(Number)), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("are green for anybody whose colour we no longer have", () => {
    for (const id of ["beige", "", null, undefined]) expect(matOf(id).id).toBe("green");
  });
});
