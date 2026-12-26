import { describe, expect, it } from "vitest";
import { visitorAddress } from "../../src/lib/address";

const from = (list: string | null, proxies: number) => visitorAddress(new Headers(list === null ? {} : { "x-forwarded-for": list }), { proxies });

describe("whose address a request counts against", () => {
  it("believes our own proxy, not what the visitor typed", () => {
    expect(from("203.0.113.9", 1)).toBe("203.0.113.9");
    expect(from("1.1.1.1, 2.2.2.2, 203.0.113.9", 1)).toBe("203.0.113.9");
  });

  it("looks past a CDN when there is one", () => {
    expect(from("1.1.1.1, 203.0.113.9, 198.51.100.4", 2)).toBe("203.0.113.9");
  });

  it("copes with a short or missing list", () => {
    expect(from("203.0.113.9", 2)).toBe("203.0.113.9");
    expect(from("", 1)).toBe("local");
    expect(from(null, 1)).toBe("local");
  });

  it("reads the header the host fills in itself, but only when we were told its name", () => {
    const h = new Headers({ "x-forwarded-for": "1.1.1.1, 100.64.0.7", "x-nf-client-connection-ip": "203.0.113.9" });
    expect(visitorAddress(h, { proxies: 1, header: "x-nf-client-connection-ip" })).toBe("203.0.113.9");
    expect(visitorAddress(h, { proxies: 1 })).toBe("100.64.0.7");
    expect(visitorAddress(h, { proxies: 1, header: "x-not-there" })).toBe("100.64.0.7");
  });
});
