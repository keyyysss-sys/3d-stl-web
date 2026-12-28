import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { codeOf } from "../lib/typed";
import { addKey, cookieOptions, KEYS_COOKIE } from "./auth/cookies";
import { clientIp } from "./auth/viewer";
import { db, schema } from "./db";
import { limit } from "./limits";
import { orderToken, tokenMatches } from "./orders/core";
import { linkedQuotes } from "./quotes/service";

/** The cookie as it was sent. A damaged one opens nothing, and must not stop a good link from working. */
function keysOf(req: Request): string | undefined {
  const raw = /(?:^|;\s*)fettle_orders=([^;]*)/.exec(req.headers.get("cookie") ?? "")?.[1];
  try { return raw && decodeURIComponent(raw); } catch { return undefined; }
}

/** Goes on to the page with these keys in a cookie, so they do not stay in the address bar to be shared by accident. */
function letIn(req: Request, to: string, keys: [string, string][]): NextResponse {
  const res = new NextResponse(null, { status: 303, headers: { location: `${to}${new URL(req.url).search}`, "referrer-policy": "no-referrer", "cache-control": "no-store" } });
  if (keys.length) res.cookies.set(KEYS_COOKIE, keys.reduce<string | undefined>((all, [what, key]) => addKey(all, what, key), keysOf(req))!, cookieOptions(180));
  return res;
}

/** Opens an order or a brief from the private link in an email. */
export async function openLink(req: Request, table: "orders" | "designRequests", code: string, token: string): Promise<NextResponse> {
  await limit(`link:${await clientIp()}`, 600, 600);
  const T = schema[table], to = `/${table === "orders" ? "orders" : "requests"}/${encodeURIComponent(code)}`;
  const [row] = await db.select({ id: T.id, code: T.code, accessTokenHash: T.accessTokenHash }).from(T).where(eq(T.code, codeOf(code)));
  if (!row || !tokenMatches(row, token)) return letIn(req, to, []);
  // One email covers everything in a parcel, so its link opens all of it.
  const O = schema.orders, rest = table === "orders" ? await db.select({ id: O.id, code: O.code }).from(O).where(and(ne(O.id, row.id), sql`${O.parcelId} = (select x.parcel_id from orders x where x.id = ${row.id})`)) : [];
  return letIn(req, to, [...rest.map((o): [string, string] => [o.code, orderToken(o.id)]), [row.code, token]]);
}

/** Opens a price the same way. */
export async function openPrice(req: Request, id: string, key: string): Promise<NextResponse> {
  await limit(`link:${await clientIp()}`, 600, 600);
  return letIn(req, `/quote/${encodeURIComponent(id)}`, linkedQuotes({ userId: null, visitorId: null, orderKeys: { [id]: key } }).map((x) => [x, key]));
}
