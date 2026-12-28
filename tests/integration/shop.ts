import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { closeDb, db, schema } from "@/server/db";
import type { ShipTo } from "@/server/db/schema";
import type { Viewer } from "@/server/files/service";
import { checkoutQuotes } from "@/server/orders/checkout";
import { canMove, type OrderStatus } from "@/server/orders/state";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { binaryStl, boxTris } from "../shapes";
import { FakeStripe } from "./fake-stripe";
import { drain, pay, place, upload, visitor, wipe } from "./world";

/** Real parts are never a whole number of millimetres, so neither is this one. */
export const part = binaryStl(boxTris(40.3, 30.25, 25.17));
export const home: ShipTo = { name: "Sam Nguyen", line1: "1 Test Street", line2: null, suburb: "Brunswick", state: "VIC", postcode: "3056" };
export const contact = { name: "Sam Nguyen", email: "sam@example.test" };

/** Starts a Stripe stand-in for one test file and gives every test an empty shop. */
export function openShop(): FakeStripe {
  const stripe = new FakeStripe();
  beforeAll(() => stripe.start());
  afterAll(async () => {
    await stripe.stop();
    await closeDb();
  });
  beforeEach(async () => {
    await wipe();
    stripe.reset();
  });
  return stripe;
}

export const order = async () => (await db.select().from(schema.orders).orderBy(schema.orders.createdAt))[0];
export const emails = async () => (await db.select({ kind: schema.emails.kind }).from(schema.emails)).map((e) => e.kind).sort();
export const history = async (id: string) => (await db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, id)).orderBy(schema.orderEvents.createdAt)).map((e) => e.toStatus ?? "note");

export async function priced(v: Viewer, patch = {}, to = "brunswick vic") {
  const f = await upload(v, part, "bracket.stl");
  const id = await createQuote(v, { fileId: f.id }, await place(to));
  await drain();
  if (Object.keys(patch).length) {
    await updateQuote(v, id, patch);
    await drain();
  }
  return getQuote(v, id);
}

export async function bought(stripe: FakeStripe, v: Viewer = visitor(), patch = {}) {
  const q = await priced(v, patch);
  expect(q.status).toBe("priced");
  await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
  const o = await order();
  await pay(stripe, o.checkoutId);
  await drain();
  return { v, q, o: await order() };
}

type Order = typeof schema.orders.$inferSelect;
const { orderStatus, actorType } = schema;

/** The first step on the shortest way from one status to another that anybody may go. */
function step(kind: Order["kind"], from: OrderStatus, to: OrderStatus): OrderStatus {
  const back = new Map<OrderStatus, OrderStatus>(), next = [from];
  for (const at of next) for (const s of orderStatus.enumValues) if (s !== from && !back.has(s) && actorType.enumValues.some((a) => canMove(kind, at, s, a))) { back.set(s, at); next.push(s); }
  if (!back.has(to)) throw new Error(`A ${kind} cannot go from ${from} to ${to}`);
  while (back.get(to) !== from) to = back.get(to)!;
  return to;
}

/** Takes orders to a status without the pages, but by steps that are allowed: the database refuses any other. */
export async function take(which: SQL | undefined, to: OrderStatus): Promise<void> {
  const O = schema.orders;
  for (;;) {
    const left = await db.select({ id: O.id, kind: O.kind, status: O.status }).from(O).where(and(which, ne(O.status, to)));
    if (!left.length) return;
    for (const at of new Set(left.map((o) => o.status))) for (const kind of ["print", "design"] as const) {
      const ids = left.filter((o) => o.status === at && o.kind === kind).map((o) => o.id);
      if (!ids.length) continue;
      const status = step(kind, at, to), when = (c: SQL, on: OrderStatus[]) => (on.includes(status) ? sql`coalesce(${c}, now())` : c);
      await db.update(O).set({ status, placedAt: sql`coalesce(placed_at, now())`, dispatchedAt: when(sql`dispatched_at`, ["dispatched"]), deliveredAt: when(sql`delivered_at`, ["delivered", "completed"]), completedAt: when(sql`completed_at`, ["completed"]) }).where(inArray(O.id, ids));
    }
  }
}

/** More orders like a paid one, each paid for on a page of its own and as far along as it says. */
export async function ordersLike(o: Order, each: Partial<Order>[]): Promise<Order[]> {
  const O = schema.orders, letter = o.code[0];
  const [c] = await db.select().from(schema.checkouts).where(eq(schema.checkouts.id, o.checkoutId)), [p] = await db.select().from(schema.payments).where(eq(schema.payments.checkoutId, o.checkoutId));
  const rows = each.map((x, i) => ({ ...o, id: randomUUID() as string, code: `${letter}-${1000 + i}`, ...x, checkoutId: randomUUID() as string }));
  await db.transaction(async (tx) => {
    await tx.insert(schema.checkouts).values(rows.map((r) => ({ ...c, id: r.checkoutId, status: "open" as const, totalCents: r.totalCents })));
    await tx.insert(O).values(rows.map((r) => ({ ...r, status: "awaiting_payment" as const, placedAt: null })));
    await tx.insert(schema.payments).values(rows.map((r) => ({ ...p, id: randomUUID(), checkoutId: r.checkoutId, amountCents: r.totalCents, sessionId: null, paymentIntentId: `pi_${r.id}`, chargeId: null })));
    await tx.update(schema.checkouts).set({ status: "paid" }).where(inArray(schema.checkouts.id, rows.map((r) => r.checkoutId)));
  });
  for (const status of new Set(rows.map((r) => r.status))) await take(inArray(O.id, rows.filter((r) => r.status === status).map((r) => r.id)), status);
  for (const r of rows) await db.update(O).set({ placedAt: r.placedAt, updatedAt: r.updatedAt }).where(eq(O.id, r.id));
  const made = new Map((await db.select().from(O).where(inArray(O.id, rows.map((r) => r.id)))).map((x) => [x.id, x]));
  return rows.map((r) => made.get(r.id)!);
}

/** A month goes by. The timers that were waiting for it still have to be run with `drain({ hurry })`. */
export const monthLater = (orderId: string) => db.update(schema.orders).set({ dispatchBy: "2020-01-01", arriveFrom: "2020-01-02", arriveTo: "2020-01-06", deliveredAt: sql`delivered_at - interval '30 days'`, dispatchedAt: sql`dispatched_at - interval '30 days'` }).where(eq(schema.orders.id, orderId));
