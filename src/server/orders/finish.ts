import { POLICY } from "../../config";
import type { Conn } from "../db";
import { enqueue } from "../jobs/queue";
import type { Order } from "./core";

const DAY = 86_400_000;

/** Until when the customer can say something is wrong, counted from when it arrived or should have. */
export function speakUpBy(o: Pick<Order, "kind" | "status" | "arriveTo" | "dispatchedAt" | "deliveredAt">): Date {
  const since = (d: Date | null, days: number) => new Date((d ?? new Date()).getTime() + days * DAY);
  if (o.kind === "design") return since(o.deliveredAt, POLICY.designReviewDays);
  if (o.status !== "dispatched") return since(o.deliveredAt, POLICY.daysToCheck);
  return o.arriveTo ? since(new Date(`${o.arriveTo}T00:00:00Z`), POLICY.daysPastArrival) : since(o.dispatchedAt, 14);
}

/** Books the day an order finishes by itself if the customer never comes back. They always get a few days from now. */
export async function scheduleFinish(tx: Conn, o: Order): Promise<void> {
  const runAt = new Date(Math.max(speakUpBy(o).getTime(), Date.now() + POLICY.daysToCheck * DAY));
  await enqueue(tx, "order.auto-complete", { orderId: o.id }, { runAt, dedupeKey: `finish:${o.id}:${o.status}:${runAt.toISOString().slice(0, 13)}` });
}

/** A problem has been settled and somebody may still be owed. Restarts the step that was waiting on it. */
export async function resume(tx: Conn, o: Order): Promise<void> {
  if (o.status === "dispatched" || o.status === "delivered") await scheduleFinish(tx, o);
  if (o.status === "completed") await enqueue(tx, "payment.transfer", { orderId: o.id }, { dedupeKey: `transfer:${o.id}`, maxAttempts: 8 });
}
