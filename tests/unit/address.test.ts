import { describe, expect, it } from "vitest";
import { visitorAddress } from "../../src/lib/address";

describe("whose address a request counts against", () => {
  it("believes our own proxy, not what the visitor typed", () => {
    expect(visitorAddress("203.0.113.9", 1)).toBe("203.0.113.9");
    expect(visitorAddress("1.1.1.1, 2.2.2.2, 203.0.113.9", 1)).toBe("203.0.113.9");
  });

  it("looks past a CDN when there is one", () => {
    expect(visitorAddress("1.1.1.1, 203.0.113.9, 198.51.100.4", 2)).toBe("203.0.113.9");
  });

  it("copes with a short or missing list", () => {
    expect(visitorAddress("203.0.113.9", 2)).toBe("203.0.113.9");
    expect(visitorAddress("", 1)).toBe("local");
    expect(visitorAddress(null, 1)).toBe("local");
  });
});
