import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { schema } from "./db";
import type { Viewer } from "./files/service";
import { hashToken } from "./orders/core";
import { linkedQuotes } from "./quotes/service";

const { orders: O, quotes: Q, designRequests: R, savedItems: S } = schema;

/**
 * What belongs to whoever is looking. With an account it is the account's. Without one it is what this browser did, and
 * that goes out of sight here once somebody has signed in and taken it with them.
 */
const theirs = (v: Viewer, t: { userId: AnyPgColumn; visitorId: AnyPgColumn }): SQL =>
  v.userId ? eq(t.userId, v.userId) : v.visitorId ? and(eq(t.visitorId, v.visitorId), isNull(t.userId))! : sql`false`;

/** What a guest opened from a private link, say on their phone. */
const opened = (v: Viewer, t: { code: AnyPgColumn; accessTokenHash: AnyPgColumn }) =>
  v.userId ? [] : Object.entries(v.orderKeys ?? {}).filter(([k]) => k.length < 36).map(([code, key]) => and(eq(t.code, code), eq(t.accessTokenHash, hashToken(key))));

export const theirOrders = (v: Viewer): SQL => or(theirs(v, O), ...opened(v, O))!;
export const theirBriefs = (v: Viewer): SQL => or(theirs(v, R), ...opened(v, R))!;
export const theirPrices = (v: Viewer): SQL => {
  const linked = v.userId ? [] : linkedQuotes(v);
  return or(theirs(v, Q), linked.length ? inArray(Q.id, linked) : undefined)!;
};
export const theirSaved = (v: Viewer): SQL => theirs(v, S);
