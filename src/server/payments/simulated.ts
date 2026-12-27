import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import type { PaymentDriver } from "./driver";

const id = (p: string) => `sim_${p}_${randomBytes(9).toString("hex")}`;

/**
 * Stands in for Stripe on a developer's machine. No money exists here: every page and record it
 * touches says "simulated", and `env.ts` refuses to start with it in production.
 */
export const simulatedDriver: PaymentDriver = {
  name: "simulated",
  async createSession(i) {
    const sessionId = id("session");
    return { sessionId, url: `/pay/simulated/${sessionId}?back=${encodeURIComponent(i.cancelUrl)}&next=${encodeURIComponent(i.successUrl)}` };
  },
  async expireSession(sessionId) {
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.sessionId, sessionId));
    return p && p.status !== "pending" && p.status !== "expired" ? "complete" : "expired";
  },
  /** The page itself says so when somebody presses "pay". */
  async paidOn() {
    return null;
  },
  async refund() {
    return { id: id("refund"), status: "succeeded" };
  },
  async findTransfer() {
    return null;
  },
  async transfer(i) {
    return { id: id("transfer"), sentCents: i.amountCents };
  },
  async takeBack(i) {
    return i.leaveCents;
  },
  async createAccount() {
    return { accountId: id("account") };
  },
  async onboardingUrl(i) {
    return `/pay/simulated-onboarding?account=${i.accountId}&next=${encodeURIComponent(i.returnUrl)}`;
  },
  async dashboardUrl(i) {
    return i.returnUrl;
  },
  async accountStatus(accountId) {
    const [a] = await db.select().from(schema.payoutAccounts).where(eq(schema.payoutAccounts.providerAccountId, accountId));
    return { transfersActive: a?.transfersActive ?? false, payoutsActive: a?.payoutsActive ?? false, requirementsDue: a?.requirementsDue ?? [] };
  },
  async balance() {
    return null;
  },
};
