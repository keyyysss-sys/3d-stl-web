import type { MetadataRoute } from "next";
import { io } from "next/cache";
import { env } from "@/server/env";
import { listedPages } from "@/server/public";

const PAGES = ["", "/designs", "/upload", "/brief", "/brief/fix", "/printers", "/designers", "/how-it-works", "/sell", "/offer-design", "/sell-designs", "/licences", "/prohibited", "/privacy", "/terms"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await io();
  const at = env().APP_URL;
  return [...PAGES.map((p) => ({ url: `${at}${p}` })), ...(await listedPages()).map((p) => ({ url: `${at}${p.path}`, lastModified: p.at }))];
}
