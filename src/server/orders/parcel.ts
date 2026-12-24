import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { money } from "../../lib/format";
import { schema, type Conn } from "../db";
import { enqueue } from "../jobs/queue";
import { withShipping, type ShippingChoice } from "../quotes/pricing";
import { logEvent, move, O, type Order } from "./core";
import type { OrderStatus } from "./state";

/**
 * Prints that one maker makes and posts together share `parcel_id`. Until the parcel is posted they are one job: offered,
 * accepted, handed on and posted together. After that each print is checked, refunded and reviewed by itself.
 *
 * The postage sits on the first print in the parcel, by id. If that one is cancelled it moves to the next, because
 * something still has to be posted.
 */
const NOT_POSTED: OrderStatus[] = ["finding_maker", "needs_customer", "waitlisted", "accepted", "printing"];

/** Everything that moves together with this order, itself included. Lock the order first if you are going to change it. */
export async function jobOf(conn: Conn, o: Order): Promise<Order[]> {
  if (!o.parcelId || !NOT_POSTED.includes(o.status)) return [o];
  return conn.select().from(O).where(and(eq(O.parcelId, o.parcelId), inArray(O.status, NOT_POSTED))).orderBy(O.id);
}

export const samePostage = (title: string) => `Same parcel as ${title}`;

/** Names a job in a sentence: one title, two titles, or the first and how many more. */
export const titles = (job: { title: string }[]) => (job.length < 3 ? job.map((o) => o.title).join(" and ") : `${job[0].title} and ${job.length - 1} more`);
export const add = <T>(list: T[], cents: (x: T) => number) => list.reduce((n, x) => n + cents(x), 0);

/** What comes back if only this print is cancelled. While others are still to be posted, the postage stays with them. */
export const comesBack = (o: Order, job: Order[]) => o.totalCents - (job.length > 1 && job[0].id === o.id ? o.price.shippingCents : 0);

type By = { actor: "customer" | "staff"; userId?: string | null };

/** Takes one print out of a parcel that has not been posted. Gives the order back with only its own cost left on it. */
export async function leaveParcel(tx: Conn, o: Order, by: By): Promise<Order> {
  const job = await jobOf(tx, o), rest = job.filter((x) => x.id !== o.id);
  if (!rest.length) return o;
  // Fewer prints may suit other makers, so ask again. If the rest is already with someone, the search finds that out and stops.
  if (rest[0].status === "finding_maker") await enqueue(tx, "order.offer", { orderId: rest[0].id });
  else if (rest[0].status === "needs_customer" || rest[0].status === "waitlisted") await searchAgain(tx, rest, { ...by, message: `${o.title} is no longer in this parcel, so we are asking makers again for the rest.` });
  const save = async (x: Order, ship: ShippingChoice | null, set: Partial<typeof O.$inferInsert> = {}) => {
    const price = ship ? withShipping(x.price, ship) : x.price;
    return (await tx.update(O).set({ ...set, price, totalCents: price.totalCents }).where(eq(O.id, x.id)).returning())[0];
  };
  if (job[0].id !== o.id) return save(o, null, { parcelId: null });

  const A = schema.assignments, [next, ...others] = rest, cents = o.price.shippingCents;
  const earns = (id: string, more: number) => tx.update(A).set({ earningsCents: sql`${A.earningsCents} + ${more}` }).where(and(eq(A.orderId, id), inArray(A.status, ["offered", "accepted"])));
  await save(next, { priceCents: cents, label: o.price.shippingLabel, source: o.price.shippingSource });
  for (const x of others) await save(x, { priceCents: 0, label: samePostage(next.title), source: x.price.shippingSource });
  await earns(o.id, -cents);
  await earns(next.id, cents);
  if (cents) await logEvent(tx, next.id, { actor: "system", message: `${o.title} is no longer in this parcel, so its ${money(cents)} postage is counted here now. Nobody pays more.` });
  return save(o, { priceCents: 0, label: samePostage(next.title), source: o.price.shippingSource }, { parcelId: null });
}

/** Starts a new round of offers for a job, whatever it was waiting for. */
export async function searchAgain(tx: Conn, job: Order[], by: Parameters<typeof move>[3]): Promise<void> {
  for (const o of job) {
    if (o.status === "finding_maker") await logEvent(tx, o.id, { actor: by.actor, userId: by.userId, to: "finding_maker", message: by.message });
    else await move(tx, o, "finding_maker", by, { makerId: null, printerId: null });
  }
  await tx.update(schema.waitlist).set({ notifiedAt: new Date() }).where(and(inArray(schema.waitlist.orderId, job.map((o) => o.id)), isNull(schema.waitlist.notifiedAt)));
  await askAround(tx, job[0]);
}

/** Books the search for a maker. One search covers everything in the parcel, and it is safe to repeat. */
export const askAround = (tx: Conn, o: Order) => enqueue(tx, "order.offer", { orderId: o.id }, { dedupeKey: `offer:${o.parcelId ?? o.id}` });
