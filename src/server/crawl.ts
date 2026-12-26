import type { MetadataRoute } from "next";
import type { Env } from "./env";

/** Pages that belong to one person, or that are the same page with a different question in the address. */
const PRIVATE = ["/account", "/admin", "/api/", "/bag", "/checkout", "/designer/", "/maker", "/o/", "/orders", "/pay", "/q/", "/quote", "/r/", "/requests", "/reset", "/search", "/unfinished", "/verify"];

/** What search engines may read. A test site full of made-up makers has no business in search results. */
export function crawlRules(e: Pick<Env, "SHOW_DEMO" | "PAYMENTS" | "APP_URL">): MetadataRoute.Robots {
  if (e.SHOW_DEMO === "true" || e.PAYMENTS !== "stripe") return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/", disallow: PRIVATE }, sitemap: `${e.APP_URL}/sitemap.xml` };
}
