import { and, eq } from "drizzle-orm";
import { schema, type Conn } from "../db";
import { enqueue } from "../jobs/queue";

/** The first tries are seconds and minutes apart, then an hour. We owe this money, so that goes on for two weeks. */
const TWO_WEEKS = 14 * 24;

/**
 * Brings what a maker or designer has been sent in line with what they are owed. `because` names something new, such as a
 * refund, that must be looked at even if an earlier payment is still on its way.
 */
export const queuePay = (tx: Conn, orderId: string, because?: string) =>
  enqueue(tx, "payment.transfer", { orderId }, { dedupeKey: ["transfer", orderId, because].filter(Boolean).join(":"), maxAttempts: TWO_WEEKS });

/** The same, without waiting for the next try. */
export async function payNow(tx: Conn, orderId: string): Promise<void> {
  const J = schema.jobs;
  await tx.update(J).set({ runAt: new Date() }).where(and(eq(J.dedupeKey, `transfer:${orderId}`), eq(J.status, "queued")));
  await queuePay(tx, orderId);
}

/** A refund that stays stuck for a few hours goes to staff, because the customer should not have to wait longer to hear. */
export const queueRefund = (tx: Conn, refundId: string) => enqueue(tx, "payment.refund", { refundId }, { dedupeKey: `refund:${refundId}`, maxAttempts: 8 });
