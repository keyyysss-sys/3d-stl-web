import { and, eq, inArray } from "drizzle-orm";
import { describeError } from "../../lib/describe-error";
import { db, schema, type Conn } from "../db";
import { Refused } from "../errors";
import { payments } from "../payments/driver";
import { move, O } from "./core";

/** Closes earlier unpaid attempts for the same thing, so nobody can pay twice. */
export async function closeEarlierAttempts(where: { quoteIds: string[] } | { projectId: string }): Promise<void> {
  const rows = await db.selectDistinct({ checkoutId: O.checkoutId }).from(O).where(and(eq(O.status, "awaiting_payment"), "quoteIds" in where ? inArray(O.quoteId, where.quoteIds) : eq(O.projectId, where.projectId)));
  for (const r of rows) await closeCheckout(r.checkoutId, "The payment page was closed before paying.");
}

/** Expires the payment page first. If the customer had in fact just paid, that wins. */
export async function closeCheckout(checkoutId: string, message: string): Promise<void> {
  const [pay] = await db.select().from(schema.payments).where(and(eq(schema.payments.checkoutId, checkoutId), eq(schema.payments.status, "pending")));
  if (pay?.sessionId && (await payments()?.expireSession(pay.sessionId)) === "complete") throw new Refused("This has just been paid. Your order page will update in a moment.", 409);
  await db.transaction((tx) => shutCheckout(tx, checkoutId, message));
}

/** The part of closing a payment page that happens in our own books. */
export async function shutCheckout(tx: Conn, checkoutId: string, message: string): Promise<void> {
  const [c] = await tx.select().from(schema.checkouts).where(eq(schema.checkouts.id, checkoutId)).for("update");
  if (c?.status !== "open") return;
  await tx.update(schema.checkouts).set({ status: "expired" }).where(eq(schema.checkouts.id, checkoutId));
  await tx.update(schema.payments).set({ status: "expired" }).where(and(eq(schema.payments.checkoutId, checkoutId), eq(schema.payments.status, "pending")));
  for (const o of await tx.select().from(O).where(and(eq(O.checkoutId, checkoutId), eq(O.status, "awaiting_payment")))) await move(tx, o, "cancelled", { actor: "system", message });
}

/** Closes every payment page for hiring this designer. One that cannot be closed in time is caught when the money arrives. */
export async function closeAttemptsToHire(designerId: string): Promise<void> {
  for (const o of await db.selectDistinct({ checkoutId: O.checkoutId }).from(O).where(and(eq(O.designerId, designerId), eq(O.status, "awaiting_payment")))) {
    await closeCheckout(o.checkoutId, "The designer can no longer take work here.").catch((e) => {
      if (!(e instanceof Refused)) console.error(JSON.stringify({ level: "error", msg: "payment page not closed", checkoutId: o.checkoutId, error: describeError(e) }));
    });
  }
}
