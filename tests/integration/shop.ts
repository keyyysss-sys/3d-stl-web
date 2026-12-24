import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { closeDb, db, schema } from "@/server/db";
import type { ShipTo } from "@/server/db/schema";
import type { Viewer } from "@/server/files/service";
import { checkoutQuotes } from "@/server/orders/checkout";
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
    stripe.calls = [];
    stripe.refundStatus = "succeeded";
  });
  return stripe;
}

export const order = async () => (await db.select().from(schema.orders).orderBy(schema.orders.createdAt))[0];
export const emails = async () => (await db.select({ kind: schema.emails.kind }).from(schema.emails)).map((e) => e.kind).sort();
export const history = async (id: string) => (await db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, id)).orderBy(schema.orderEvents.createdAt)).map((e) => e.toStatus ?? "note");

export async function priced(v: Viewer, patch = {}) {
  const f = await upload(v, part, "bracket.stl");
  const id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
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

/** A month goes by. The timers that were waiting for it still have to be run with `drain({ hurry })`. */
export const monthLater = (orderId: string) => db.update(schema.orders).set({ arriveFrom: "2020-01-02", arriveTo: "2020-01-06", deliveredAt: sql`delivered_at - interval '30 days'`, dispatchedAt: sql`dispatched_at - interval '30 days'` }).where(eq(schema.orders.id, orderId));
