import { expect, it } from "vitest";
import { describeError } from "@/lib/describe-error";

it("never repeats the values of a failed query", () => {
  const e = new Error('Failed query: insert into "orders" ("email") values ($1)\nparams: sam@example.test,1 Test Street', { cause: new Error("duplicate key value violates unique constraint") });
  for (const text of [describeError(e), describeError(e, true)]) {
    expect(text).toMatch(/^Database error on orders: duplicate key/);
    expect(text).not.toMatch(/sam@|Test Street/);
  }
  expect(describeError(new Error("Stripe is down"))).toBe("Stripe is down");
});

it("says why a call to another service failed, not only that it did", () => {
  const e = (cause: Error) => new TypeError("fetch failed", { cause });
  expect(describeError(e(new Error("getaddrinfo ENOTFOUND api.example.test")))).toBe("Could not connect: getaddrinfo ENOTFOUND api.example.test");
  // Refused on both IPv6 and IPv4: the reason is only in the code.
  expect(describeError(e(Object.assign(new AggregateError([new Error("one"), new Error("two")]), { code: "ECONNREFUSED" })))).toBe("Could not connect: ECONNREFUSED");
  expect(describeError(e(new Error("other side closed")), true)).toMatch(/^Could not connect: other side closed\n\s+at /);
  expect(describeError(new TypeError("fetch failed"))).toBe("fetch failed");
});
