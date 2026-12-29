import type { MetadataRoute } from "next";
import { io } from "next/cache";
import { env } from "@/server/env";
import { hobbies, listedPages } from "@/server/public";

const PAGES = ["", "/designs", "/upload", "/brief", "/brief/fix", "/printers", "/designers", "/how-it-works", "/sell", "/offer-design", "/sell-designs", "/licences", "/prohibited", "/refunds", "/terms", "/privacy", "/cookies", "/contact"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await io();
  const at = env().APP_URL;
  // A hobby gets a page in search results once there is something on it.
  return [...PAGES.map((p) => ({ url: `${at}${p}` })), ...(await hobbies()).map((h) => ({ url: `${at}/into/${h.id}` })), ...(await listedPages()).map((p) => ({ url: `${at}${p.path}`, lastModified: p.at }))];
}
