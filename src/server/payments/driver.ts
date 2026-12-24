import { env } from "../env";
import { simulatedDriver } from "./simulated";
import { stripeDriver } from "./stripe";

export type Line = { name: string; detail?: string; amountCents: number };
export type AccountStatus = { transfersActive: boolean; payoutsActive: boolean; requirementsDue: string[] };

/** What the marketplace needs from a payment company. Every write carries an idempotency key. */
export interface PaymentDriver {
  name: "stripe" | "simulated";
  createSession(i: { checkoutId: string; email: string; lines: Line[]; successUrl: string; cancelUrl: string; expiresAt: Date; attempt: string }): Promise<{ sessionId: string; url: string }>;
  /** Closes an unpaid page. Says `complete` if the customer got there first. */
  expireSession(sessionId: string): Promise<"expired" | "complete">;
  refund(i: { paymentIntentId: string; amountCents: number; key: string }): Promise<{ id: string; status: "succeeded" | "processing" | "failed" }>;
  /** Moves money from our balance to a provider, tied to the customer's charge so it cannot outrun it. */
  transfer(i: { accountId: string; amountCents: number; chargeId: string; group: string; key: string }): Promise<{ id: string }>;
  reverseTransfer(i: { transferId: string; amountCents: number; key: string }): Promise<void>;
  createAccount(i: { userId: string; email: string; name: string }): Promise<{ accountId: string }>;
  onboardingUrl(i: { accountId: string; returnUrl: string; refreshUrl: string }): Promise<string>;
  dashboardUrl(i: { accountId: string; returnUrl: string }): Promise<string>;
  accountStatus(accountId: string): Promise<AccountStatus>;
}

/** Null when payments are switched off, so callers must say so instead of pretending. */
export function payments(): PaymentDriver | null {
  const mode = env().PAYMENTS;
  return mode === "stripe" ? stripeDriver() : mode === "simulated" ? simulatedDriver : null;
}
export const paymentMode = () => env().PAYMENTS;
