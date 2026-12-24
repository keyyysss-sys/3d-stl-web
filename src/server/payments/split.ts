import { sql } from "drizzle-orm";
import { schema } from "../db";

/**
 * How an order's money divides once refunds have come out of it. Both sides give back in proportion, so we never keep
 * commission on money that went back. Everything that pays, takes back or shows a share goes through here.
 */
export function split(o: { totalCents: number; platformFeeCents: number; status?: string }, refundedCents: number) {
  const over = o.status === "refunded" || o.status === "cancelled";
  const leftCents = over ? 0 : Math.max(0, o.totalCents - refundedCents);
  const providerCents = Math.round(((o.totalCents - o.platformFeeCents) * leftCents) / o.totalCents);
  return { leftCents, providerCents, commissionCents: leftCents - providerCents };
}

/** What has gone back to the customer on each order of the surrounding query. */
export const refundedOn = sql<number>`coalesce((select sum(x.amount_cents) from refunds x where x.order_id = ${schema.orders.id} and x.status = 'succeeded'), 0)::int`;

/** The same sum as `split`, for adding up many unfinished orders in one query. */
export const providerShare = sql<number>`round((${schema.orders.totalCents} - ${schema.orders.platformFeeCents}) * (${schema.orders.totalCents} - ${refundedOn})::numeric / ${schema.orders.totalCents})`;

/** Until it has been posted or is ready to collect, a print can still move to another maker, who has to be paid in full. */
export const canPartRefund = (o: { kind: string; status: string }) => o.kind === "design" || ["ready", "dispatched", "delivered", "completed"].includes(o.status);
