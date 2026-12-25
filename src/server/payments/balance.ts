import { sql } from "drizzle-orm";
import { money } from "../../lib/format";
import { db } from "../db";
import { sendEmail } from "../email/outbox";
import { env } from "../env";
import { site } from "../orders/core";
import { payments, type Balance } from "./driver";
import { providerShare, refundedOn, refundOwed } from "./split";

export type OurBalance = Balance & {
  /** Belongs to orders that are not finished, to makers and designers who are, and to customers waiting for a refund. */
  heldCents: number;
  /** What can go to our own bank without taking any of that. */
  spareCents: number;
  /** How much less Stripe holds than we already know we have to pay out. */
  shortCents: number;
};

/**
 * What is in our Stripe balance and how much of it is ours. Customers' money lands there when they pay, and makers are paid
 * out of it days or weeks later. Left alone, Stripe sends the whole balance to our bank by itself, and then there is nothing
 * to pay them with. https://docs.stripe.com/connect/account-balances
 */
export async function ourBalance(): Promise<OurBalance | null> {
  const b = await payments()?.balance();
  if (!b) return null;
  // While a dispute is being argued Stripe has already taken its amount out, so those orders are left out here.
  const { rows: [r] } = await db.execute<{ held: string; owed: string }>(sql`
    with ours as (
      select orders.id, orders.status, orders.total_cents - ${refundedOn} as left_cents, ${providerShare} as share_cents, greatest(t.amount_cents - t.sent_cents, 0) as unsent_cents,
        (select coalesce(sum(x.amount_cents), 0) from refunds x where x.order_id = orders.id and (x.status in ('approved', 'processing') or ${refundOwed("x")})) as returning_cents
      from orders join payments p on p.checkout_id = orders.checkout_id left join transfers t on t.order_id = orders.id
      where p.provider = 'stripe' and p.livemode = ${b.live} and p.status in ('succeeded', 'partially_refunded', 'refunded')
        and not exists (select 1 from disputes d where d.payment_id = p.id and d.status in ('needs_response', 'under_review', 'lost') and d.decision is null))
    select coalesce(sum(case when status in ('completed', 'refunded') then coalesce(unsent_cents, 0) + returning_cents else left_cents end), 0) as held,
      coalesce(sum(case when status in ('completed', 'refunded') then coalesce(unsent_cents, 0) + returning_cents when status = 'cancelled' then left_cents else share_cents end), 0) as owed
    from ours`);
  const heldCents = Number(r.held), all = b.readyCents + b.clearingCents;
  return { ...b, heldCents, spareCents: Math.max(0, Math.min(b.readyCents, all - heldCents)), shortCents: Math.max(0, Number(r.owed) - all) };
}

/** Everything in Stripe is sent to our bank without anyone asking, makers' money included. */
export const sweeps = (b: Balance) => !!b.sweep && b.sweep !== "manual";

/** Job, once a day. Says so while there is still time, because Stripe does not let most Australian businesses put money back in. */
export async function watchBalance(now = new Date()): Promise<void> {
  const inbox = env().SUPPORT_EMAIL, b = inbox ? await ourBalance() : null;
  if (!inbox || !b || (!sweeps(b) && !b.shortCents)) return;
  const week = Math.floor(now.getTime() / (7 * 86_400_000));
  await sendEmail(db, {
    kind: "staff-balance", to: inbox, dedupeKey: `staff-balance:${week}`, subject: sweeps(b) ? "Stripe is sending makers’ money to your bank" : `Stripe holds ${money(b.shortCents)} less than you owe`,
    body: [
      ...(sweeps(b) ? ["Stripe is set to send your whole balance to your bank by itself. Part of it belongs to makers, designers and customers, and once it has gone we cannot pay them.", "In Stripe, open Settings, then Payouts, and choose manual payouts. After that, send yourself only what the money page says is yours."] : []),
      ...(b.shortCents ? [`Paid work and refunds come to ${money(b.shortCents)} more than Stripe holds, so some payments will fail until more sales come in.`] : []),
    ],
    action: { label: "See the balance", url: site("/admin/money") },
  });
}
