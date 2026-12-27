import { expect, it } from "vitest";
import { ownPage } from "@/lib/own-page";

it("only ever names a page of ours, whatever a browser would make of the address", () => {
  for (const ours of ["/", "/account", "/sell/start?name=Sam&into=bikes#mat", "/designs?q=a%2F%2Fb"]) expect(ownPage(ours)).toBe(ours);
  for (const theirs of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "\t//evil.example", "/./\\evil.example", "/x/..//evil.example", "https://evil.example", "javascript:alert(1)", "evil.example", "", null, undefined, ["/account"]]) {
    const page = ownPage(theirs, "/bag");
    expect(new URL(page, "https://shop.example").origin, JSON.stringify(theirs)).toBe("https://shop.example");
    expect(page).toBe("/bag");
  }
});
