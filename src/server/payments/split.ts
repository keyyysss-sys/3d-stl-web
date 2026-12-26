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

/**
 * A refund that failed, or came back from the customer's bank, and that they are still owed. That ends when so much has
 * been returned that it no longer fits, or when their bank has taken the whole payment back. `r` is what the surrounding
 * query calls the refunds table.
 */
const owed = (r: string) => `(${r}.status = 'failed' and ${r}.amount_cents <= (select o.total_cents from orders o where o.id = ${r}.order_id) - (select coalesce(sum(done.amount_cents), 0) from refunds done where done.order_id = ${r}.order_id and done.status = 'succeeded') and not exists (select 1 from disputes d where d.payment_id = ${r}.payment_id and d.status = 'lost'))`;
export const refundOwed = (r: string) => sql.raw(owed(r));
/** Somebody is still waiting for this refund, so nobody is paid for the order yet. */
export const refundOpen = (r: string) => sql.raw(`(${r}.status in ('requested','approved','processing') or ${owed(r)})`);
/** A person has to do something about it: decide, send it again, or find out why it has not left after a day. */
export const refundNeedsUs = (r: string) => sql.raw(`(${r}.status = 'requested' or (${r}.status in ('approved','processing') and ${r}.updated_at < now() - interval '1 day') or ${owed(r)})`);

/** Until it has been posted or is ready to collect, a print can still move to another maker, who has to be paid in full. */
export const canPartRefund = (o: { kind: string; status: string }) => o.kind === "design" || ["ready", "dispatched", "delivered", "completed"].includes(o.status);
