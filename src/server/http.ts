import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { describeError } from "../lib/describe-error";
import { Refused } from "./errors";

/** Runs a JSON endpoint. Problems we can explain keep their message; the rest are logged and stay vague. */
export async function endpoint<T>(req: Request, fn: () => Promise<T>): Promise<NextResponse> {
  // Browsers say where a request came from. Another site has no business posting here.
  const from = req.headers.get("sec-fetch-site");
  if (req.method !== "GET" && from && from !== "same-origin" && from !== "none") return NextResponse.json({ error: "This request came from another site." }, { status: 403 });
  try {
    return NextResponse.json((await fn()) ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError) return NextResponse.json({ error: "That request was not in the expected form." }, { status: 400 });
    console.error(JSON.stringify({ level: "error", msg: "endpoint failed", path: new URL(req.url).pathname, error: describeError(e, true) }));
    return NextResponse.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
}
