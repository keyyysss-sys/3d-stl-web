import Stripe from "stripe";
import { env } from "../env";
import type { AccountStatus, PaymentDriver } from "./driver";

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
    async refund(i) {
      const r = await stripe().refunds.create({ payment_intent: i.paymentIntentId, amount: i.amountCents, metadata: { refund: i.key } }, { idempotencyKey: i.key });
      return { id: r.id, status: r.status === "succeeded" ? "succeeded" : r.status === "failed" || r.status === "canceled" ? "failed" : "processing" };
    },
    async transfer(i) {
      const t = await stripe().transfers.create({ currency: "aud", amount: i.amountCents, destination: i.accountId, source_transaction: i.chargeId, transfer_group: i.group }, { idempotencyKey: i.key });
      return { id: t.id };
    },
    async reverseTransfer(i) {
      await stripe().transfers.createReversal(i.transferId, { amount: i.amountCents }, { idempotencyKey: i.key });
    },
    async createAccount(i) {
      const a = await stripe().v2.core.accounts.create({
        contact_email: i.email, display_name: i.name, dashboard: "express", identity: { country: "au" },
        configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
        defaults: { currency: "aud", responsibilities: { fees_collector: "application", losses_collector: "application" } },
        metadata: { user_id: i.userId }, include: [...ACCOUNT_FIELDS],
      }, { idempotencyKey: `account:${i.userId}` });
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
  };
}
