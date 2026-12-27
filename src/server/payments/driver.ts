import { env } from "../env";
import { simulatedDriver } from "./simulated";
import { stripeDriver } from "./stripe";

export type Line = { name: string; detail?: string; amountCents: number };
export type AccountStatus = { transfersActive: boolean; payoutsActive: boolean; requirementsDue: string[] };
/** Our own balance. `sweep` is how often it goes to our bank without anyone asking: "manual" when it does not, null when we could not find out. */
export type Balance = { readyCents: number; clearingCents: number; sweep: string | null; live: boolean };

/** The payment company looked at a request to move money and said no. Nothing moved. Anything less clear than that is thrown as it came. */
export class Declined extends Error {}

/**
 * What the marketplace needs from a payment company. Moving money can fail in a way that leaves us unsure whether it
 * happened, so `refund`, `transfer` and `takeBack` can each be asked again and still happen once. `tries` counts the
 * clear refusals so far. Raising it makes the next request a new one.
 */
export interface PaymentDriver {
  name: "stripe" | "simulated";
  createSession(i: { checkoutId: string; email: string; lines: Line[]; successUrl: string; cancelUrl: string; expiresAt: Date; attempt: string }): Promise<{ sessionId: string; url: string }>;
  /** Closes an unpaid page. Says `complete` if the customer got there first. */
  expireSession(sessionId: string): Promise<"expired" | "complete">;
  /** Asks what became of a payment page. Null unless the money has really been taken. */
  paidOn(sessionId: string): Promise<{ paymentIntentId: string; chargeId: string | null; amountCents: number; livemode: boolean } | null>;
  refund(i: { id: string; tries: number; paymentIntentId: string; amountCents: number }): Promise<{ id: string; status: "succeeded" | "processing" | "failed" }>;
  /** What an earlier `transfer` for this id did, in case its answer never reached us. */
  findTransfer(i: { id: string; group: string }): Promise<{ id: string; sentCents: number } | null>;
  /** Moves money from our balance to a provider, tied to the customer's charge so it cannot outrun it. */
  transfer(i: { id: string; tries: number; accountId: string; amountCents: number; chargeId: string; group: string }): Promise<{ id: string; sentCents: number }>;
  /** Takes back whatever leaves the provider with this much of a transfer. Returns what they are left with. */
  takeBack(i: { transferId: string; tries: number; leaveCents: number }): Promise<number>;
  createAccount(i: { userId: string; email: string; name: string }): Promise<{ accountId: string }>;
  onboardingUrl(i: { accountId: string; returnUrl: string; refreshUrl: string }): Promise<string>;
  dashboardUrl(i: { accountId: string; returnUrl: string }): Promise<string>;
  accountStatus(accountId: string): Promise<AccountStatus>;
  /** Null when there is no real money to look at. */
  balance(): Promise<Balance | null>;
}

/** Null when payments are switched off, so callers must say so instead of pretending. */
export function payments(): PaymentDriver | null {
  const mode = env().PAYMENTS;
  return mode === "stripe" ? stripeDriver() : mode === "simulated" ? simulatedDriver : null;
}
export const paymentMode = () => env().PAYMENTS;
