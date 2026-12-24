import "server-only";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { addKey, cookieOptions, KEYS_COOKIE } from "./auth/cookies";
import { clientIp } from "./auth/viewer";
import { db, schema } from "./db";
import { limit } from "./limits";
import { tokenMatches } from "./orders/core";

/**
 * Opens an order or a brief from the private link in an email. The key moves into a cookie, so it does not
 * stay in the address bar to be shared by accident.
 */
export async function openLink(req: Request, table: "orders" | "designRequests", code: string, token: string): Promise<NextResponse> {
  await limit(`link:${await clientIp()}`, 60, 600);
  const T = schema[table], to = `/${table === "orders" ? "orders" : "requests"}/${encodeURIComponent(code)}`;
  const [row] = await db.select({ code: T.code, accessTokenHash: T.accessTokenHash }).from(T).where(eq(T.code, code.toUpperCase()));
  const res = new NextResponse(null, { status: 303, headers: { location: `${to}${new URL(req.url).search}`, "referrer-policy": "no-referrer", "cache-control": "no-store" } });
  if (row && tokenMatches(row, token)) {
    const raw = /(?:^|;\s*)fettle_orders=([^;]*)/.exec(req.headers.get("cookie") ?? "")?.[1];
    res.cookies.set(KEYS_COOKIE, addKey(raw && decodeURIComponent(raw), row.code, token), cookieOptions(180));
  }
  return res;
}
