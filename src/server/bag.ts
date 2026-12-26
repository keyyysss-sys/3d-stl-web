import { and, desc, eq, inArray, isNotNull, or, type SQL } from "drizzle-orm";
import { BAG_LIMIT } from "./auth/cookies";
import { db, schema } from "./db";
import { Refused } from "./errors";
import type { Viewer } from "./files/service";
import { getQuote, linkedQuotes, mustBeListed } from "./quotes/service";

const Q = schema.quotes;
function mine(v: Viewer): SQL | undefined {
  const linked = linkedQuotes(v);
  return or(v.userId ? eq(Q.userId, v.userId) : undefined, v.visitorId ? eq(Q.visitorId, v.visitorId) : undefined, linked.length ? inArray(Q.id, linked) : undefined);
}

/** What is in the bag. It lives in the database, so it is still there tomorrow or after signing in. */
export async function bagIds(v: Viewer): Promise<string[]> {
  const theirs = mine(v);
  if (!theirs) return [];
  const rows = await db.select({ id: Q.id }).from(Q).where(and(theirs, isNotNull(Q.baggedAt), inArray(Q.status, ["analysing", "slicing", "priced", "needs_manual", "manual_requested"]))).orderBy(desc(Q.baggedAt)).limit(BAG_LIMIT);
  return rows.map((r) => r.id);
}

export async function setInBag(v: Viewer, quoteId: string, inBag: boolean): Promise<void> {
  const q = await getQuote(v, quoteId);
  if (inBag && q.status !== "priced") throw new Refused("Wait for the price before adding this to your bag.", 409);
  if (inBag) await mustBeListed(q);
  if (inBag && (await bagIds(v)).length >= BAG_LIMIT) throw new Refused(`Your bag holds up to ${BAG_LIMIT} prints. Order these first, or remove one.`);
  await db.update(Q).set({ baggedAt: inBag ? new Date() : null }).where(eq(Q.id, q.id));
}
