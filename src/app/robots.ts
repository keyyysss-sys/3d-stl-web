import { io } from "next/cache";
import { crawlRules } from "@/server/crawl";
import { env } from "@/server/env";

export default async function robots() {
  await io();
  return crawlRules(env());
}
