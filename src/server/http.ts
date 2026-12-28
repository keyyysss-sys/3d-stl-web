import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { describeError } from "../lib/describe-error";
import { env } from "./env";
import { Refused } from "./errors";

/** Runs an endpoint that another company sends messages to. `take` says whether the message really came from them. Anything but a 200 makes them send it again. */
export async function endpointOutside(take: () => Promise<boolean>): Promise<Response> {
  try {
    const received = await take();
    return Response.json({ received }, { status: received ? 200 : 400 });
  } catch (e) {
    if (e instanceof Refused) return Response.json({ received: false }, { status: e.status });
    throw e;
  }
}

/** Browsers say where a request came from, and older ones at least name the site. Another site has no business posting here, or having a private file made. */
export function fromElsewhere(req: Request): boolean {
  const from = req.headers.get("sec-fetch-site"), origin = req.headers.get("origin");
  if (from) return from !== "same-origin" && from !== "none";
  return !!origin && origin !== new URL(env().APP_URL).origin && URL.parse(origin)?.host !== req.headers.get("host");
}

/** Runs a JSON endpoint. Problems we can explain keep their message; the rest are logged and stay vague. */
export async function endpoint<T>(req: Request, fn: () => Promise<T>): Promise<NextResponse> {
  if (req.method !== "GET" && fromElsewhere(req)) return NextResponse.json({ error: "This request came from another site." }, { status: 403 });
  try {
    return NextResponse.json((await fn()) ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError) return NextResponse.json({ error: "That request was not in the expected form." }, { status: 400 });
    console.error(JSON.stringify({ level: "error", msg: "endpoint failed", path: new URL(req.url).pathname, error: describeError(e, true) }));
    return NextResponse.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
}
