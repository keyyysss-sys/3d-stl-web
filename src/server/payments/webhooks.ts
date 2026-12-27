import { describeError } from "../../lib/describe-error";
import { eq, inArray } from "drizzle-orm";
import type Stripe from "stripe";
import { date, money } from "../../lib/format";
import { db, schema } from "../db";
import { notify, sendEmail, tellStaff } from "../email/outbox";
import { env } from "../env";
import { enqueue } from "../jobs/queue";
import { closeCheckout } from "../orders/attempts";
import { O, site, userEmail } from "../orders/core";
import { adoptRefund } from "../orders/customer";
import { resume } from "../orders/finish";
import { recordPaid, settleRefund, syncPayoutAccount } from "./service";
import { stripe } from "./stripe";

/**
 * Checks the signature against each destination's secret and stores the event once. Stripe is
 * answered straight away; the work happens in a job, with retries.
 */
export async function acceptStripeEvent(body: string, signature: string | null): Promise<"stored" | "duplicate" | "rejected"> {
  if (!signature) return "rejected";
  let event: { id: string; type: string } | null = null;
  for (const secret of env().STRIPE_WEBHOOK_SECRETS) {
    if (event) break;
    try {
      // Accounts v2 sends small notifications, v1 sends full events. Both carry the same signature.
      event = JSON.parse(body)?.object === "v2.core.event" ? stripe().parseEventNotification(body, signature, secret) : stripe().webhooks.constructEvent(body, signature, secret);
    } catch {
      // Try the next secret.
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

/** Where a payout can be, earliest first. */
const STAGES = ["pending", "in_transit", "paid", "canceled", "failed"] as const;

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

/** Job: we stored a message and could not act on it, however often we tried. Somebody may have paid for something they are not getting. */
export async function messageStuck(eventId: string, error: string): Promise<void> {
  const [row] = await db.select({ type: schema.webhookEvents.type }).from(schema.webhookEvents).where(eq(schema.webhookEvents.id, eventId));
  if (!row) return;
  await tellStaff(db, {
    kind: "staff-payment", dedupeKey: `staff-message:${eventId}`, subject: "A message from Stripe could not be handled",
    body: ["Stripe told us about a payment, refund or payout, and we could not put it on record. A customer may have paid without getting their order.", [["Message", `${row.type}, ${eventId}`], ["What went wrong", error.slice(0, 300)]], "Look at it in Stripe’s dashboard, then try it again on the system page."], action: { label: "Open the system page", url: site("/admin/system") },
  });
}

/**
 * Whether a message is about this site's own money. Stripe sends a live site test messages from makers' accounts as well,
 * and says to check: https://docs.stripe.com/connect/webhooks. What happens inside somebody else's account only matters
 * to us when it is a payout to their bank.
 */
const isOurs = (event: { livemode: boolean; account?: string; type: string }) =>
  event.livemode === !!env().STRIPE_SECRET_KEY?.includes("_live_") && (!event.account || event.type.startsWith("payout."));

async function handle(event: Stripe.Event & { related_object?: { id: string }; account?: string }): Promise<void> {
  if (!isOurs(event)) return;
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
      // The same Stripe account may sell something else as well. Every page of ours carries our number for it.
      if (!s.client_reference_id && !s.metadata?.checkout_id) return;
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
    case "refund.created":
    case "refund.updated":
    case "refund.failed": {
      const r = event.data.object as Stripe.Refund, ours = r.metadata?.refund;
      // The ones we ask for carry a note saying so. Any other was made by hand in Stripe's dashboard.
      if (r.status === "succeeded" && !ours) await adoptRefund({ id: r.id, paymentIntentId: idOf(r.payment_intent), amountCents: r.amount });
      if (r.status === "succeeded") await settleRefund({ id: r.id, ours }, "succeeded");
      else if (r.status === "failed" || r.status === "canceled") await settleRefund({ id: r.id, ours }, "failed", r.failure_reason ?? undefined);
      return;
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      // Messages can arrive in any order, so ask where it stands now instead of believing the message.
      const d = await stripe().disputes.retrieve((event.data.object as Stripe.Dispute).id);
      const [p] = await db.select().from(schema.payments).where(eq(schema.payments.paymentIntentId, idOf(d.payment_intent) ?? ""));
      if (!p) return;
      const due = d.evidence_details?.due_by ? new Date(d.evidence_details.due_by * 1000) : null;
      await db.insert(schema.disputes).values({ paymentId: p.id, providerDisputeId: d.id, status: d.status, reason: d.reason, amountCents: d.amount, evidenceDueBy: due })
        .onConflictDoUpdate({ target: schema.disputes.providerDisputeId, set: { status: d.status, evidenceDueBy: due } });
      // The bank decides against us if nobody answers in time, so this one goes to the inbox as well as the staff page.
      const inbox = env().SUPPORT_EMAIL;
      if (inbox && d.status.endsWith("needs_response")) await sendEmail(db, { kind: "staff-dispute", to: inbox, dedupeKey: `staff-dispute:${d.id}`, subject: `A customer has disputed ${money(d.amount)}`, body: ["They asked their bank to take the money back. If nobody answers, we lose it.", ...(due ? [`Answer in the Stripe dashboard by ${date(due)}.`] : [])], action: { label: "See which order it is", url: site("/admin/money#disputes") } });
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
      const status = STAGES.find((s) => s === p.status) ?? "pending";
      // A message that comes late or twice never moves a payout backwards, and a bounce is only told once.
      const before = STAGES.slice(0, STAGES.indexOf(status) + (status === "failed" ? 0 : 1));
      const set = { status, failureMessage: p.failure_message ?? null, arrivalDate: new Date(p.arrival_date * 1000).toISOString().slice(0, 10) };
      await db.transaction(async (tx) => {
        const [moved] = await tx.insert(schema.payouts).values({ payoutAccountId: acct.id, providerPayoutId: p.id, amountCents: p.amount, ...set }).onConflictDoUpdate({ target: schema.payouts.providerPayoutId, set, setWhere: inArray(schema.payouts.status, before) }).returning({ id: schema.payouts.id });
        if (!moved || status !== "failed") return;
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
