import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, or, sql } from "drizzle-orm";
import { db, schema, type Conn } from "../db";
import { env } from "../env";
import { Refused } from "../errors";
import type { Viewer } from "../files/service";
import { refundOpen, refundOwed } from "../payments/split";
import { assertMove, NotAllowed, type Actor, type OrderStatus } from "./state";

export type Order = typeof schema.orders.$inferSelect;
export type Assignment = typeof schema.assignments.$inferSelect;
export const O = schema.orders;

/** Guest links are derived, not stored, so a database leak does not open anyone's order. */
export const orderToken = (id: string) => createHmac("sha256", env().AUTH_SECRET).update(`order:${id}`).digest("base64url").slice(0, 32);
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export function tokenMatches(order: Pick<Order, "accessTokenHash">, token: string): boolean {
  const a = Buffer.from(order.accessTokenHash), b = Buffer.from(hashToken(token));
  return a.length === b.length && timingSafeEqual(a, b);
}
export const orderLink = (o: Pick<Order, "id" | "code">) => `${env().APP_URL}/o/${o.code}/${orderToken(o.id)}`;
export const site = (path: string) => `${env().APP_URL}${path}`;

/** Locks an order and everything in the same parcel, always in the same sequence, so two people acting at once take turns. */
export async function lockOrder(tx: Conn, id: string): Promise<Order> {
  const rows = await tx.select().from(O).where(or(eq(O.id, id), sql`${O.parcelId} = (select x.parcel_id from orders x where x.id = ${id})`)).orderBy(O.id).for("update");
  const o = rows.find((r) => r.id === id);
  if (!o) throw new Refused("We could not find that order.", 404);
  return o;
}

export async function logEvent(tx: Conn, orderId: string, e: { actor: Actor; userId?: string | null; from?: OrderStatus; to?: OrderStatus; message: string; customerVisible?: boolean }): Promise<void> {
  await tx.insert(schema.orderEvents).values({ orderId, actor: e.actor, actorUserId: e.userId ?? null, fromStatus: e.from, toStatus: e.to, message: e.message, customerVisible: e.customerVisible ?? true });
}

/** The only way an order changes status. Checks the rule book, writes the change and its history together. */
export async function move(tx: Conn, o: Order, to: OrderStatus, by: { actor: Actor; userId?: string | null; message: string }, set: Partial<typeof O.$inferInsert> = {}): Promise<Order> {
  try {
    assertMove(o.kind, o.status, to, by.actor);
  } catch (e) {
    if (e instanceof NotAllowed) throw new Refused("That is not possible at this stage of the order. Refresh to see where it is up to.", 409);
    throw e;
  }
  const [next] = await tx.update(O).set({ ...set, status: to }).where(and(eq(O.id, o.id), eq(O.status, o.status))).returning();
  if (!next) throw new Refused("This order just changed. Refresh and try again.", 409);
  await logEvent(tx, o.id, { actor: by.actor, userId: by.userId, from: o.status, to, message: by.message });
  return next;
}

/** Customers see their own orders: by account, or by the link we emailed, which sets a cookie. */
export async function getOrderFor(viewer: Viewer & { orderKeys?: Record<string, string> }, code: string): Promise<Order> {
  const [o] = await db.select().from(O).where(eq(O.code, code.toUpperCase()));
  const key = viewer.orderKeys?.[code.toUpperCase()];
  const allowed = o && ((viewer.userId && o.userId === viewer.userId) || (viewer.visitorId && o.visitorId === viewer.visitorId) || (key && tokenMatches(o, key)) || viewer.staff);
  if (!allowed) throw new Refused("We could not find that order. Open it from the link in your email, or sign in.", 404);
  return o;
}

export async function makerForUser(conn: Conn, userId: string) {
  return (await conn.select().from(schema.makers).where(eq(schema.makers.userId, userId)))[0];
}

/** Loads an order for the maker who holds it. Nobody else gets past this. */
export async function orderForMaker(tx: Conn, userId: string, orderId: string): Promise<{ order: Order; maker: typeof schema.makers.$inferSelect }> {
  const maker = await makerForUser(tx, userId);
  const order = maker ? await lockOrder(tx, orderId).catch(() => null) : null;
  if (!maker || !order || order.makerId !== maker.id) throw new Refused("We could not find that job.", 404);
  return { order, maker };
}

export async function liveAssignment(tx: Conn, orderId: string): Promise<Assignment | undefined> {
  return (await tx.select().from(schema.assignments).where(and(eq(schema.assignments.orderId, orderId), or(eq(schema.assignments.status, "offered"), eq(schema.assignments.status, "accepted")))))[0];
}

export const userEmail = async (conn: Conn, userId: string) => (await conn.select({ email: schema.users.email, name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)))[0];

/** An order's refunds, oldest first. `owed` marks one that failed and that the customer is still waiting for. */
export const refundsOf = async (conn: Conn, orderId: string) =>
  (await conn.select({ r: schema.refunds, owed: sql<boolean>`${refundOwed("refunds")}` }).from(schema.refunds).where(eq(schema.refunds.orderId, orderId)).orderBy(asc(schema.refunds.createdAt))).map(({ r, owed }) => ({ ...r, owed }));

export const hasOpenProblem = async (conn: Conn, orderId: string) => {
  const [r] = await conn.select({ n: sql<number>`count(*)` }).from(schema.refunds).where(and(eq(schema.refunds.orderId, orderId), refundOpen("refunds")));
  const [d] = await conn.select({ n: sql<number>`count(*)` }).from(schema.disputes).innerJoin(schema.payments, eq(schema.payments.id, schema.disputes.paymentId)).innerJoin(O, eq(O.checkoutId, schema.payments.checkoutId))
    .where(and(eq(O.id, orderId), sql`${schema.disputes.status} not in ('won','warning_closed','prevented') and ${schema.disputes.decision} is null`));
  return Number(r.n) + Number(d.n) > 0;
};
