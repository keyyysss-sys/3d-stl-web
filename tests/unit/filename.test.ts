import { describe, expect, it } from "vitest";
import { cleanName, disposition } from "../../src/lib/filename";

describe("file names", () => {
  it("keeps what someone called their file", () => {
    expect(cleanName("cover, left side (v2).stl")).toBe("cover, left side (v2).stl");
    expect(cleanName("Halterung für Küche & Bad.3mf")).toBe("Halterung für Küche & Bad.3mf");
    expect(cleanName("歯車.step")).toBe("歯車.step");
  });

  it("drops folders, hidden characters and line breaks", () => {
    expect(cleanName("C:\\Users\\me\\part.stl")).toBe("part.stl");
    expect(cleanName("../../etc/part.stl")).toBe("part.stl");
    expect(cleanName("part\r\nset-cookie: a.stl")).toBe("partset-cookie: a.stl");
    // A right-to-left mark can make "exe.stl" read as "lts.exe" and the other way round.
    expect(cleanName("photo\u202Egpj.stl")).toBe("photogpj.stl");
    expect(cleanName("\u200B")).toBe("file");
  });

  it("keeps the ending of a very long name", () => {
    const n = cleanName(`${"é".repeat(300)}.stl`);
    expect([...n]).toHaveLength(120);
    expect(n.endsWith(".stl")).toBe(true);
  });

  it("puts any name safely in a download header", () => {
    expect(disposition("attachment", "a \"b\" 100%.stl")).toBe("attachment; filename=\"a _b_ 100_.stl\"; filename*=UTF-8''a%20%22b%22%20100%25.stl");
    expect(disposition("inline", "Küche (1).jpg")).toBe("inline; filename=\"K_che (1).jpg\"; filename*=UTF-8''K%C3%BCche%20%281%29.jpg");
  });
});
