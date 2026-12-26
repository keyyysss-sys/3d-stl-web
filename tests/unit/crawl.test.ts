import { expect, it } from "vitest";
import { crawlRules } from "@/server/crawl";

const live = { SHOW_DEMO: "false", PAYMENTS: "stripe", APP_URL: "https://example.com" } as const;

it("lets search engines read a live site, but not anybody's orders", () => {
  const { rules, sitemap } = crawlRules(live);
  expect(sitemap).toBe("https://example.com/sitemap.xml");
  expect(rules).toMatchObject({ allow: "/" });
  const closed = (rules as { disallow: string[] }).disallow, blocked = (p: string) => closed.some((c) => p.startsWith(c));
  for (const p of ["/orders/P-ABC", "/o/P-ABC/key", "/account", "/admin/money", "/maker/jobs/1", "/designer/payouts", "/quote/1", "/q/1/key"]) expect(blocked(p), p).toBe(true);
  for (const p of ["/", "/designs/star-knob", "/printers/a", "/designers", "/designers/a", "/offer-design", "/privacy"]) expect(blocked(p), p).toBe(false);
});

it("keeps test sites out of search results", () => {
  const nothing = { rules: { userAgent: "*", disallow: "/" } };
  expect(crawlRules({ ...live, SHOW_DEMO: "true" })).toEqual(nothing);
  expect(crawlRules({ ...live, PAYMENTS: "simulated" })).toEqual(nothing);
  expect(crawlRules({ ...live, PAYMENTS: "off" })).toEqual(nothing);
});
