import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { Refused } from "../errors";
import type { Viewer } from "../files/service";
import { getOrderFor } from "../orders/core";

const R = schema.reviews;

/**
 * One review per finished order, by the person who paid for it. The database repeats both checks
 * with a trigger and a unique key, so no other code path can add an unearned one.
 */
export async function leaveReview(viewer: Viewer & { orderKeys?: Record<string, string> }, code: string, i: { rating: number; body: string }): Promise<void> {
  const o = await getOrderFor({ ...viewer, staff: false }, code);
  if (!["delivered", "completed"].includes(o.status)) throw new Refused("You can review this once it has arrived.", 409);
  if (!Number.isInteger(i.rating) || i.rating < 1 || i.rating > 5) throw new Refused("Choose a rating from 1 to 5.");
  if (o.makerId || o.designerId) {
    const T = o.makerId ? schema.makers : schema.designers, U = schema.users;
    const [subject] = await db.select({ userId: U.id, email: U.email }).from(T).innerJoin(U, eq(U.id, T.userId)).where(eq(T.id, (o.makerId ?? o.designerId)!));
    // Also when they ordered from themselves without signing in.
    if ([viewer.userId, o.userId].includes(subject.userId) || o.email.toLowerCase() === subject.email.toLowerCase()) throw new Refused("You cannot review your own work.", 403);
  }
  const [row] = await db.insert(R).values({ orderId: o.id, makerId: o.makerId, designerId: o.designerId, rating: i.rating, body: i.body.trim().slice(0, 2000), authorName: publicName(o.customerName) }).onConflictDoNothing().returning();
  if (!row) throw new Refused("You have already reviewed this order.", 409);
}

/** `Sam Nguyen` becomes `Sam N.` */
export function publicName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest.at(-1)![0].toUpperCase()}.` : first;
}

export async function reviewsFor(where: { makerId: string } | { designerId: string }, limit = 20) {
  return db.select({ id: R.id, rating: R.rating, body: R.body, author: R.authorName, at: R.createdAt, title: schema.orders.title }).from(R).innerJoin(schema.orders, eq(schema.orders.id, R.orderId))
    .where(and("makerId" in where ? eq(R.makerId, where.makerId) : eq(R.designerId, where.designerId), eq(R.status, "published"))).orderBy(desc(R.createdAt)).limit(limit);
}

export async function reportContent(viewer: Viewer, subject: { reviewId: string } | { designId: string }, reason: string): Promise<void> {
  if (reason.trim().length < 5) throw new Refused("Please tell us what is wrong.");
  await db.insert(schema.reports).values({ ...subject, reason: reason.trim().slice(0, 1000), reporterUserId: viewer.userId });
}
