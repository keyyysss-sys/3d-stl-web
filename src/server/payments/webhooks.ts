import { describeError } from "../../lib/describe-error";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { money } from "../../lib/format";
import { db, schema } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { enqueue } from "../jobs/queue";
import { closeCheckout } from "../orders/checkout";
import { O, site, userEmail } from "../orders/core";
import { resume } from "../orders/finish";
import { recordPaid, settleRefund, syncPayoutAccount } from "./service";
import { stripe } from "./stripe";

/**
 * Checks the signature against either endpoint secret and stores the event once. Stripe is
 * answered straight away; the work happens in a job, with retries.
 */
export async function acceptStripeEvent(body: string, signature: string | null): Promise<"stored" | "duplicate" | "rejected"> {
  if (!signature) return "rejected";
  const e = env();
  let event: { id: string; type: string } | null = null;
  for (const secret of [e.STRIPE_WEBHOOK_SECRET, e.STRIPE_CONNECT_WEBHOOK_SECRET]) {
    if (!secret || event) continue;
    try {
      // Accounts v2 sends small notifications, v1 sends full events. Both carry the same signature.
      event = JSON.parse(body)?.object === "v2.core.event" ? stripe().parseEventNotification(body, signature, secret) : stripe().webhooks.constructEvent(body, signature, secret);
    } catch {
      // Try the other secret.
    }
  }
  if (!event) return "rejected";
  const id = event.id, type = event.type;
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(schema.webhookEvents).values({ id, provider: "stripe", type, payload: JSON.parse(body) }).onConflictDoNothing().returning({ id: schema.webhookEvents.id });
    if (!row) return "duplicate";
    await enqueue(tx, "webhook.process", { eventId: id }, { dedupeKey: `webhook:${id}`, maxAttempts: 10 });
    return "stored";
  });
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));

/** Job: act on one stored event. Every branch can run twice without harm. */
export async function processStripeEvent(eventId: string): Promise<void> {
  const W = schema.webhookEvents;
  const [row] = await db.select().from(W).where(eq(W.id, eventId));
  if (!row || row.processedAt) return;
  const event = row.payload as unknown as Stripe.Event & { related_object?: { id: string }; account?: string };
  try {
    await handle(event);
    await db.update(W).set({ processedAt: new Date(), error: null }).where(eq(W.id, eventId));
  } catch (e) {
    await db.update(W).set({ error: describeError(e) }).where(eq(W.id, eventId));
    throw e;
  }
}

async function handle(event: Stripe.Event & { related_object?: { id: string }; account?: string }): Promise<void> {
  const type = event.type as string;
  if (type.startsWith("v2.core.account")) {
    if (event.related_object) await syncPayoutAccount(event.related_object.id);
    return;
  }
  switch (type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object as Stripe.Checkout.Session;
      // Bank debits complete the page before the money arrives. Only "paid" counts.
      if (s.payment_status !== "paid") return;
      const paymentIntentId = idOf(s.payment_intent)!;
      const pi = await stripe().paymentIntents.retrieve(paymentIntentId);
      await recordPaid({ sessionId: s.id, paymentIntentId, chargeId: idOf(pi.latest_charge), amountCents: s.amount_total!, livemode: s.livemode });
      return;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.client_reference_id) await closeCheckout(s.client_reference_id, "The payment was not completed.");
      return;
    }
    case "refund.updated":
    case "refund.failed": {
      const r = event.data.object as Stripe.Refund;
      if (r.status === "succeeded") await settleRefund(r.id, "succeeded");
      else if (r.status === "failed" || r.status === "canceled") await settleRefund(r.id, "failed", r.failure_reason ?? undefined);
      return;
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      const d = event.data.object as Stripe.Dispute;
      const [p] = await db.select().from(schema.payments).where(eq(schema.payments.paymentIntentId, idOf(d.payment_intent) ?? ""));
      if (!p) return;
      const due = d.evidence_details?.due_by ? new Date(d.evidence_details.due_by * 1000) : null;
      await db.insert(schema.disputes).values({ paymentId: p.id, providerDisputeId: d.id, status: d.status, reason: d.reason, amountCents: d.amount, evidenceDueBy: due })
        .onConflictDoUpdate({ target: schema.disputes.providerDisputeId, set: { status: d.status, evidenceDueBy: due } });
      // A lost dispute waits for staff, because the money has gone and someone has to decide who bears it.
      if (["won", "warning_closed", "prevented"].includes(d.status)) for (const o of await db.select().from(O).where(eq(O.checkoutId, p.checkoutId))) await resume(db, o);
      return;
    }
    case "payout.created":
    case "payout.updated":
    case "payout.paid":
    case "payout.failed":
    case "payout.canceled": {
      const p = event.data.object as Stripe.Payout;
      const [acct] = event.account ? await db.select().from(schema.payoutAccounts).where(eq(schema.payoutAccounts.providerAccountId, event.account)) : [];
      if (!acct) return;
      const status = (["pending", "in_transit", "paid", "failed", "canceled"] as const).find((s) => s === p.status) ?? "pending";
      const set = { status, failureMessage: p.failure_message ?? null, arrivalDate: new Date(p.arrival_date * 1000).toISOString().slice(0, 10) };
      await db.transaction(async (tx) => {
        await tx.insert(schema.payouts).values({ payoutAccountId: acct.id, providerPayoutId: p.id, amountCents: p.amount, ...set }).onConflictDoUpdate({ target: schema.payouts.providerPayoutId, set });
        if (status !== "failed") return;
        const who = await userEmail(tx, acct.userId);
        const [isMaker] = await tx.select({ id: schema.makers.id }).from(schema.makers).where(eq(schema.makers.userId, acct.userId));
        const page = isMaker ? "/maker/payouts" : "/designer/payouts";
        await notify(tx, acct.userId, { title: `Your bank returned a payout of ${money(p.amount)}`, href: page });
        await sendEmail(tx, { kind: "payout-failed", to: who.email, dedupeKey: `payout-failed:${p.id}`, subject: `Your bank returned a payout of ${money(p.amount)}`, body: ["The money is safe in your payout balance. Please check your bank details and it will be sent again.", ...(p.failure_message ? [p.failure_message] : [])], action: { label: "Check bank details", url: site(page) } });
      });
      return;
    }
    default:
      // Stored for the record. Nothing to do.
      return;
  }
}
