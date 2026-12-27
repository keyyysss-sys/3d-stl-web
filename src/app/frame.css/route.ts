import { io } from "next/cache";
import { notices } from "@/server/notices";
import { anybody } from "@/server/public";

/**
 * The words of the notices above the header, so the browser can hold exactly the room they take (`Strip` in src/ui/chrome.tsx).
 * The first part of a page is made when the site is built, before anybody knows its settings, and the notices themselves come
 * too late: everything below would jump. The browser waits for a stylesheet before it paints, so this never waits long itself.
 */
export async function GET() {
  await io();
  const there = await Promise.race([anybody().catch(() => "open" as const), new Promise<"open">((r) => setTimeout(r, 400, "open"))]);
  const n = notices(there), show = (at: string, say: string) => `${at}{display:block}${at}::before{content:${JSON.stringify(say)}}`;
  const css = [n.test && show(".strip-test", n.test), n.there && `${show(".strip-there", `${n.there.say} `)}.strip-there>b::before{content:${JSON.stringify(n.there.join)}}`].filter(Boolean).join("\n");
  return new Response(css, { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=60" } });
}
