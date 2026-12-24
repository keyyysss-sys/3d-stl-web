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
