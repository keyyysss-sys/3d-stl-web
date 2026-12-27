import { describe, expect, it } from "vitest";
import { codeOf, noNul, oneLine, whole, withoutLinks } from "@/lib/typed";
import { f, read } from "@/server/action";
import { one } from "@/ui/searched";
import { z } from "zod";

describe("a number from an address", () => {
  it("is always a whole number between the two limits, whatever somebody typed", () => {
    const page = (v: string | null) => whole(v, 1, 500);
    expect(["3", " 7 ", "500"].map(page)).toEqual([3, 7, 500]);
    // Half a page would stop the database, and so would a page further than it can count.
    expect(["1.3", "2.99", "1e300", "Infinity", "501"].map(page)).toEqual([1, 2, 500, 500, 500]);
    for (const odd of [null, "", "abc", "NaN", "0", "-4", "-Infinity", "0.5", "1,5", "\0"]) expect(page(odd), String(odd)).toBe(1);
    expect([null, "10", "37.5", "10000"].map((v) => whole(v, 30, 480))).toEqual([30, 30, 37, 480]);
    expect([null, "0", "-1", "2"].map((v) => whole(v, 0, 9))).toEqual([0, 0, 0, 2]);
  });
});

describe("the character NUL", () => {
  it("never gets from an address or a form to the database, which refuses it", () => {
    expect(noNul("a\0b\0")).toBe("ab");
    expect(codeOf("p-7k\0")).toBe("P-7K");
    expect([one("a\0b"), one(["\0", "x"]), one("\0"), one(undefined)]).toEqual(["ab", null, null, null]);
    const form = new FormData();
    for (const [k, v] of [["name", "Sam\0"], ["empty", "\0"], ["ids", "a\0"], ["ids", "\0"], ["json", JSON.stringify([{ label: "Post\0" }])]]) form.append(k, v);
    expect(read(form, { name: f.text("your name"), empty: f.maybe(), ids: z.array(z.string()), json: f.json(z.array(z.object({ label: z.string() }))) })).toEqual({ name: "Sam", empty: null, ids: ["a"], json: [{ label: "Post" }] });
  });
});

describe("a title in an email", () => {
  it("stays on one line", () => {
    expect(oneLine("Gear\r\nBcc: everyone@example.test\u2028 for a\tdrill ")).toBe("Gear Bcc: everyone@example.test for a drill");
  });

  it("has nothing in it that a mail program turns into a link, and keeps its measurements", () => {
    expect(withoutLinks("Win at https://evil.example/now or www.evil.co.uk, evil。example")).toBe("Win at evil example/now or www evil co uk, evil example");
    for (const fine of ["Spacer M4.5x20, 0.4 mm. It broke.", "Knob for the 1.5 L kettle", "$120.00"]) expect(withoutLinks(fine)).toBe(fine);
  });
});
