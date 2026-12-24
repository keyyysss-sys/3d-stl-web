import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { addKey, cookieOptions, KEYS_COOKIE } from "./auth/cookies";
import { clientIp } from "./auth/viewer";
import { db, schema } from "./db";
import { limit } from "./limits";
import { orderToken, tokenMatches } from "./orders/core";

/**
 * Opens an order or a brief from the private link in an email. The key moves into a cookie, so it does not
 * stay in the address bar to be shared by accident.
 */
export async function openLink(req: Request, table: "orders" | "designRequests", code: string, token: string): Promise<NextResponse> {
  await limit(`link:${await clientIp()}`, 60, 600);
  const T = schema[table], to = `/${table === "orders" ? "orders" : "requests"}/${encodeURIComponent(code)}`;
  const [row] = await db.select({ id: T.id, code: T.code, accessTokenHash: T.accessTokenHash }).from(T).where(eq(T.code, code.toUpperCase()));
  const res = new NextResponse(null, { status: 303, headers: { location: `${to}${new URL(req.url).search}`, "referrer-policy": "no-referrer", "cache-control": "no-store" } });
  if (row && tokenMatches(row, token)) {
    // One email covers everything in a parcel, so its link opens all of it.
    const O = schema.orders, rest = table === "orders" ? await db.select({ id: O.id, code: O.code }).from(O).where(and(ne(O.id, row.id), sql`${O.parcelId} = (select x.parcel_id from orders x where x.id = ${row.id})`)) : [];
    const raw = /(?:^|;\s*)fettle_orders=([^;]*)/.exec(req.headers.get("cookie") ?? "")?.[1];
    const keys = [...rest.map((o) => [o.code, orderToken(o.id)]), [row.code, token]].reduce<string | undefined>((all, [c, t]) => addKey(all, c, t), raw && decodeURIComponent(raw));
    res.cookies.set(KEYS_COOKIE, keys!, cookieOptions(180));
  }
  return res;
}
