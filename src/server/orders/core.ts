import { createHash, timingSafeEqual } from "node:crypto";
import { and, asc, eq, or, sql, type SQL } from "drizzle-orm";
import { codeOf } from "../../lib/typed";
import { db, schema, type Conn } from "../db";
import { env } from "../env";
import { Refused } from "../errors";
import { enqueue } from "../jobs/queue";
import type { Viewer } from "../files/service";
import { keyFor } from "../keys";
import { refundOpen, refundOwed } from "../payments/split";
import { assertMove, AT_WORK, NotAllowed, type Actor, type OrderStatus } from "./state";

export type Order = typeof schema.orders.$inferSelect;
export type Assignment = typeof schema.assignments.$inferSelect;
export const O = schema.orders;
/** Where it is going, for finding the nearest maker. */
export const pointOf = (o: Pick<Order, "destLat" | "destLng">) => (o.destLat !== null && o.destLng !== null ? { lat: o.destLat, lng: o.destLng } : null);

export const orderToken = (id: string) => keyFor("order", id);
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export function tokenMatches(order: Pick<Order, "accessTokenHash">, token: string): boolean {
  const a = Buffer.from(order.accessTokenHash), b = Buffer.from(hashToken(token));
  return a.length === b.length && timingSafeEqual(a, b);
}
export const orderLink = (o: Pick<Order, "id" | "code">) => `${env().APP_URL}/o/${o.code}/${orderToken(o.id)}`;
/** The same for a design brief. */
export const requestLink = (r: { id: string; code: string }) => `${env().APP_URL}/r/${r.code}/${orderToken(r.id)}`;
export const site = (path: string) => `${env().APP_URL}${path}`;

/** Locks an order and everything in the same parcel, always in the same sequence, so two people acting at once take turns. */
export async function lockOrder(tx: Conn, id: string): Promise<Order> {
  const rows = await tx.select().from(O).where(or(eq(O.id, id), sql`${O.parcelId} = (select x.parcel_id from orders x where x.id = ${id})`)).orderBy(O.id).for("update");
  const o = rows.find((r) => r.id === id);
  if (!o) throw new Refused("We could not find that order.", 404);
  return o;
}
/** The same, or null when there is no such order. A database in trouble is something else, and has to be heard of. */
export const lockIfThere = (tx: Conn, id: string) => lockOrder(tx, id).catch((e: unknown) => { if (e instanceof Refused) return null; throw e; });

export async function logEvent(tx: Conn, orderId: string, e: { actor: Actor; userId?: string | null; from?: OrderStatus; to?: OrderStatus; message: string; customerVisible?: boolean }): Promise<void> {
  await tx.insert(schema.orderEvents).values({ orderId, actor: e.actor, actorUserId: e.userId ?? null, fromStatus: e.from, toStatus: e.to, message: e.message, customerVisible: e.customerVisible ?? true });
}

/** While it is here it takes up one of the jobs a maker can have at once. So does an open payment page. */
const WITH_MAKER: OrderStatus[] = ["accepted", "printing"];

/** Somebody may be able to take one of the orders on the waiting list, because they came back or have room again. */
export const lookAtWaiting = (conn: Conn) => enqueue(conn, "waitlist.check", {}, { dedupeKey: "waitlist" });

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
  if ((WITH_MAKER.includes(o.status) && !WITH_MAKER.includes(to)) || (o.kind === "print" && o.status === "awaiting_payment" && to === "cancelled")) await lookAtWaiting(tx);
  return next;
}

/** Customers see their own orders: by account, or by the link we emailed, which sets a cookie. */
export async function getOrderFor(viewer: Viewer, typed: string): Promise<Order> {
  const code = codeOf(typed), [o] = await db.select().from(O).where(eq(O.code, code)), key = viewer.orderKeys?.[code];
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
  const order = maker ? await lockIfThere(tx, orderId) : null;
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

/** `asked`: the customer or their bank wants money back, and nobody has decided. `agreed`: we have said yes, and it is not there yet. */
export type Problem = "asked" | "agreed";
/** What is unsettled on an order. `o` is what the surrounding query calls the orders table. */
const problemOn = (o: string) => {
  const refund = (which: SQL) => sql`exists (select 1 from refunds x where x.order_id = ${sql.raw(o)}.id and ${which})`;
  const disputed = sql`exists (select 1 from disputes d join payments p on p.id = d.payment_id where p.checkout_id = ${sql.raw(o)}.checkout_id and d.status not in ('won','warning_closed','prevented') and d.decision is null)`;
  return sql<Problem | null>`(case when ${refund(sql`x.status = 'requested'`)} or ${disputed} then 'asked' when ${refund(refundOpen("x"))} then 'agreed' end)`;
};
export const openProblem = async (conn: Conn, orderId: string): Promise<Problem | null> => (await conn.select({ what: problemOn("orders") }).from(O).where(eq(O.id, orderId)))[0]?.what ?? null;
export const hasOpenProblem = async (conn: Conn, orderId: string) => (await openProblem(conn, orderId)) !== null;

/**
 * Whether a maker or designer may still open the customer's files: while they work on the order, and again if something
 * turns out to be wrong with it. The privacy page promises this. Here it is for one order, and below for a query.
 */
export const needsFiles = (status: OrderStatus, problem: Problem | null) => AT_WORK.includes(status) || (status === "completed" && !!problem);
export const needsFilesOn = (o: string) => sql`(${sql.raw(o)}.status in (${sql.join(AT_WORK.map((s) => sql`${s}`), sql`, `)}) or (${sql.raw(o)}.status = 'completed' and ${problemOn(o)} is not null))`;
