import { createHash } from "node:crypto";
import Stripe from "stripe";
import { env } from "../env";
import { Declined, type AccountStatus, type PaymentDriver } from "./driver";

const store = globalThis as unknown as { __stripe?: Stripe };

export function stripe(): Stripe {
  const e = env();
  if (!e.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set");
  const base = e.STRIPE_API_BASE ? new URL(e.STRIPE_API_BASE) : null;
  return (store.__stripe ??= new Stripe(e.STRIPE_SECRET_KEY, {
    maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: "3d-print-marketplace" },
    ...(base && { host: base.hostname, port: base.port, protocol: base.protocol.replace(":", "") as "http" | "https" }),
  }));
}

const ACCOUNT_FIELDS = ["configuration.recipient", "requirements"] as const;

/** Our key is wrong, we asked too much at once, or another job is using the same key: none of these is an answer about this payment. */
const NO_ANSWER = ["StripeAuthenticationError", "StripeRateLimitError", "StripeIdempotencyError"];
/**
 * Runs a request that moves money, and tells a plain "no" apart from not knowing. Only a "no" may be followed by a new
 * key. After a timeout or a fault at Stripe the money may have moved, so the next try repeats the old key.
 * https://docs.stripe.com/error-low-level
 */
async function moving<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (e) {
    const status = e instanceof Stripe.errors.StripeError && !NO_ANSWER.includes(e.type) ? (e.statusCode ?? 0) : 0;
    // 409 means the same request is still running.
    if (status >= 400 && status < 500 && status !== 409) throw new Declined((e as Error).message.replace(/^\[req_[^\]]+\] /, ""));
    throw e;
  }
}
/** The one we made before, if its answer never reached us. Stripe forgets keys after a day, so this looks for our own note on it. */
async function ours<T extends { metadata: Stripe.Metadata | null }>(all: AsyncIterable<T>, name: string, note: string): Promise<T | null> {
  for await (const x of all) if (x.metadata?.[name] === note) return x;
  return null;
}

/**
 * Separate charges and transfers: one basket can pay several makers, and each is paid after the
 * customer has their part. Providers are Accounts v2 recipients with the Express dashboard, and the
 * platform collects fees and carries negative balances.
 * https://docs.stripe.com/connect/separate-charges-and-transfers
 */
export function stripeDriver(): PaymentDriver {
  return {
    name: "stripe",
    async createSession(i) {
      const s = await stripe().checkout.sessions.create({
        mode: "payment",
        customer_email: i.email,
        client_reference_id: i.checkoutId,
        line_items: i.lines.map((l) => ({ quantity: 1, price_data: { currency: "aud", unit_amount: l.amountCents, product_data: { name: l.name, ...(l.detail && { description: l.detail }) } } })),
        payment_intent_data: { transfer_group: i.checkoutId, metadata: { checkout_id: i.checkoutId } },
        metadata: { checkout_id: i.checkoutId },
        success_url: i.successUrl,
        cancel_url: i.cancelUrl,
        expires_at: Math.floor(i.expiresAt.getTime() / 1000),
      }, { idempotencyKey: `session:${i.checkoutId}:${i.attempt}` });
      if (!s.url) throw new Error("Stripe returned a session without a payment page");
      return { sessionId: s.id, url: s.url };
    },
    async expireSession(id) {
      try {
        await stripe().checkout.sessions.expire(id);
        return "expired";
      } catch (e) {
        // Stripe refuses when the session is no longer open. Ask which way it closed.
        if (!(e instanceof Stripe.errors.StripeInvalidRequestError)) throw e;
        return (await stripe().checkout.sessions.retrieve(id)).status === "complete" ? "complete" : "expired";
      }
    },
    async paidOn(id) {
      const s = await stripe().checkout.sessions.retrieve(id, { expand: ["payment_intent"] }), pi = s.payment_intent as Stripe.PaymentIntent | null;
      if (s.payment_status !== "paid" || !pi) return null;
      return { paymentIntentId: pi.id, chargeId: typeof pi.latest_charge === "string" ? pi.latest_charge : (pi.latest_charge?.id ?? null), amountCents: s.amount_total!, livemode: s.livemode };
    },
    async refund(i) {
      const note = `${i.id}:${i.tries}`;
      const r = (await ours(stripe().refunds.list({ payment_intent: i.paymentIntentId, limit: 100 }), "refund", note))
        ?? (await moving(() => stripe().refunds.create({ payment_intent: i.paymentIntentId, amount: i.amountCents, metadata: { refund: note } }, { idempotencyKey: `refund:${note}` })));
      return { id: r.id, status: r.status === "succeeded" ? "succeeded" : r.status === "failed" || r.status === "canceled" ? "failed" : "processing" };
    },
    async findTransfer(i) {
      const t = await ours(stripe().transfers.list({ transfer_group: i.group, limit: 100 }), "transfer", i.id);
      return t && { id: t.id, sentCents: t.amount - t.amount_reversed };
    },
    async transfer(i) {
      const t = await moving(() => stripe().transfers.create({ currency: "aud", amount: i.amountCents, destination: i.accountId, source_transaction: i.chargeId, transfer_group: i.group, metadata: { transfer: i.id } }, { idempotencyKey: `transfer:${i.id}:${i.tries}` }));
      return { id: t.id, sentCents: t.amount - t.amount_reversed };
    },
    async takeBack(i) {
      const t = await stripe().transfers.retrieve(i.transferId), has = t.amount - t.amount_reversed;
      if (has <= i.leaveCents) return has;
      // The key says what had come back when we looked. If two jobs look at the same moment, Stripe lets only one of them act on it.
      await moving(() => stripe().transfers.createReversal(t.id, { amount: has - i.leaveCents }, { idempotencyKey: `reverse:${t.id}:${t.amount_reversed}:${i.tries}` }));
      return i.leaveCents;
    },
    async createAccount(i) {
      const a = await stripe().v2.core.accounts.create({
        contact_email: i.email, display_name: i.name, dashboard: "express", identity: { country: "au" },
        configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
        defaults: { currency: "aud", responsibilities: { fees_collector: "application", losses_collector: "application" } },
        metadata: { user_id: i.userId }, include: [...ACCOUNT_FIELDS],
        // Stripe holds this kind of key for 30 days, so someone who fixes their name after a failed start needs a new one.
      }, { idempotencyKey: `account:${i.userId}:${createHash("sha256").update(`${i.email} ${i.name}`).digest("hex").slice(0, 12)}` });
      return { accountId: a.id };
    },
    async onboardingUrl(i) {
      const l = await stripe().v2.core.accountLinks.create({ account: i.accountId, use_case: { type: "account_onboarding", account_onboarding: { refresh_url: i.refreshUrl, return_url: i.returnUrl } } });
      return l.url;
    },
    async dashboardUrl(i) {
      const l = await stripe().v2.core.accountLinks.create({ account: i.accountId, use_case: { type: "account_dashboard", account_dashboard: { refresh_url: i.returnUrl } } });
      return l.url;
    },
    async accountStatus(id): Promise<AccountStatus> {
      const a = await stripe().v2.core.accounts.retrieve(id, { include: [...ACCOUNT_FIELDS] });
      const balance = a.configuration?.recipient?.capabilities?.stripe_balance;
      return {
        transfersActive: balance?.stripe_transfers?.status === "active",
        payoutsActive: balance?.payouts?.status === "active",
        requirementsDue: (a.requirements?.entries ?? []).filter((e) => e.awaiting_action_from === "user").map((e) => e.description),
      };
    },
    async balance() {
      // Someone may be waiting for a page, so ask once and quickly. A restricted key may be allowed to read the balance but
      // not its settings. Then we say we do not know.
      const once = { timeout: 5_000, maxNetworkRetries: 0 };
      const [b, s] = await Promise.all([stripe().balance.retrieve({}, once), stripe().balanceSettings.retrieve({}, once).catch(() => null)]);
      const aud = (list: { amount: number; currency: string }[]) => list.reduce((n, x) => n + (x.currency === "aud" ? x.amount : 0), 0);
      return { readyCents: aud(b.available), clearingCents: aud(b.pending), sweep: s?.payments.payouts?.schedule?.interval ?? null, live: b.livemode };
    },
  };
}
