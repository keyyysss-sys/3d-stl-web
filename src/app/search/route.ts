import { NextResponse } from "next/server";
import { cookieOptions, PLACE_COOKIE } from "@/server/auth/cookies";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { searchPlaces } from "@/server/geo";
import { spend } from "@/server/limits";
import { routeQuery } from "@/server/search/route-query";
import { track } from "@/server/track";

const PAGE = { find: "/designs", upload: "/upload", design: "/brief", fix: "/brief/fix", maker: "/printers", designer: "/designers" } as const;

/** One search box for everything. Works out what the words ask for and opens the right page with them filled in. */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!q) return NextResponse.redirect(new URL("/designs", req.url), 303);
  const r = routeQuery(q);
  // Past this many it still answers. It only stops counting, as /api/track does.
  if ((await spend(`track:${await clientIp()}`, 1, 3600)) <= 5000) await track((await getViewer()).visitorId, "search", "none");
  const place = r.place ? (await searchPlaces(r.place, 1))[0] : undefined;
  const to = new URLSearchParams({ q });
  if (r.intent === "find") to.set("words", r.keywords || q);
  if (r.specialisation && ["designer", "design", "fix"].includes(r.intent)) to.set("for", r.specialisation);
  const res = new NextResponse(null, { status: 303, headers: { location: `${PAGE[r.intent]}?${to}` } });
  if (place) res.cookies.set(PLACE_COOKIE, `${place.suburb} ${place.state} ${place.postcode}`, cookieOptions(365));
  return res;
}
