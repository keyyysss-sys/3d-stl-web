import { createServer, type Server } from "node:http";
import Stripe from "stripe";
import { SIGNED_BY, TEST_ENV } from "./settings";

type Call = { method: string; path: string; body: Record<string, string>; json: unknown; key: string | undefined };

/** Answers like Stripe over real HTTP, so the SDK's own encoding, headers and retries are exercised. */
export class FakeStripe {
  calls: Call[] = [];
  sessions = new Map<string, { id: string; status: string; amount: number; checkoutId: string; email: string }>();
  accounts = new Map<string, { transfers: string; payouts: string }>();
  /** Where each dispute stands, whatever the messages about it say. */
  disputes = new Map<string, { id: string; status: string; [k: string]: unknown }>();
  refundStatus: "succeeded" | "pending" = "succeeded";
  failNextTransfer: string | null = null;
  /** Runs once while the next transfer is on its way, before Stripe answers. */
  onTransfer: (() => PromiseLike<unknown>) | null = null;
  private seen = new Map<string, string>();
  private n = 0;
  private server?: Server;

  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c)).on("end", async () => {
        const raw = Buffer.concat(chunks).toString();
        const isJson = String(req.headers["content-type"]).includes("json");
        const path = req.url!.split("?")[0];
        const key = req.headers["idempotency-key"] as string | undefined;
        const call: Call = { method: req.method!, path, body: isJson ? {} : Object.fromEntries(new URLSearchParams(raw)), json: isJson && raw ? JSON.parse(raw) : null, key };
        this.calls.push(call);
        const during = path === "/v1/transfers" ? this.onTransfer : null;
        if (during) {
          this.onTransfer = null;
          await during();
        }
        // Stripe replays the first answer for a repeated key.
        const cacheKey = key && `${path}|${key}`;
        let status = 200;
        let out = cacheKey ? this.seen.get(cacheKey) : undefined;
        if (!out) {
          try {
            out = JSON.stringify(this.answer(call));
            if (cacheKey) this.seen.set(cacheKey, out);
          } catch (e) {
            status = 400;
            out = JSON.stringify({ error: { type: "invalid_request_error", message: (e as Error).message } });
          }
        }
        res.writeHead(status, { "content-type": "application/json", "request-id": `req_${this.calls.length}` }).end(out);
      });
    });
    const port = Number(new URL(process.env.STRIPE_API_BASE!).port);
    await new Promise<void>((ok) => this.server!.listen(port, "127.0.0.1", ok));
  }
  stop = () => new Promise((ok) => this.server?.close(ok));
  made = (path: RegExp) => this.calls.filter((c) => c.method === "POST" && path.test(c.path));

  private answer(c: Call): unknown {
    const id = (p: string) => `${p}_test_${++this.n}`;
    if (c.path === "/v1/checkout/sessions") {
      const lines = Object.entries(c.body).filter(([k]) => /unit_amount/.test(k)).map(([, v]) => Number(v));
      const s = { id: id("cs"), status: "open", amount: lines.reduce((a, b) => a + b, 0), checkoutId: c.body.client_reference_id, email: c.body.customer_email };
      this.sessions.set(s.id, s);
      return { id: s.id, object: "checkout.session", url: `https://checkout.stripe.test/${s.id}`, status: "open" };
    }
    const session = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(c.path);
    if (session) {
      const s = this.sessions.get(session[1])!;
      if (session[2]) {
        if (s.status !== "open") throw new Error(`This Session's status is ${s.status}; only open sessions can be expired.`);
        s.status = "expired";
      }
      return { id: s.id, object: "checkout.session", status: s.status };
    }
    const pi = /^\/v1\/payment_intents\/(.+)$/.exec(c.path);
    if (pi) return { id: pi[1], object: "payment_intent", latest_charge: pi[1].replace("pi_", "ch_") };
    const dp = /^\/v1\/disputes\/(.+)$/.exec(c.path);
    if (dp) return this.disputes.get(dp[1]);
    if (c.path === "/v1/refunds") return { id: id("re"), object: "refund", status: this.refundStatus };
    if (c.path === "/v1/transfers") {
      if (this.failNextTransfer) {
        const m = this.failNextTransfer;
        this.failNextTransfer = null;
        throw new Error(m);
      }
      return { id: id("tr"), object: "transfer" };
    }
    if (/\/reversals$/.test(c.path)) return { id: id("trr"), object: "transfer_reversal" };
    if (c.path === "/v2/core/accounts") {
      const a = id("acct");
      this.accounts.set(a, { transfers: "pending", payouts: "pending" });
      return this.account(a);
    }
    const acct = /^\/v2\/core\/accounts\/(.+)$/.exec(c.path);
    if (acct) return this.account(acct[1]);
    if (c.path === "/v2/core/account_links") return { object: "v2.core.account_link", url: "https://connect.stripe.test/setup" };
    throw new Error(`Unhandled ${c.method} ${c.path}`);
  }
  private account(id: string) {
    const a = this.accounts.get(id)!;
    return {
      id, object: "v2.core.account", configuration: { recipient: { applied: true, capabilities: { stripe_balance: { stripe_transfers: { status: a.transfers, status_details: [] }, payouts: { status: a.payouts, status_details: [] } } } } },
      requirements: { entries: a.transfers === "active" ? [] : [{ awaiting_action_from: "user", description: "external_account" }] },
    };
  }
}

/** The bank takes the customer's side of the argument somewhere new, and Stripe tells us. */
export function disputeEvent(stripe: FakeStripe, type: "created" | "updated" | "closed", status: string, o: { totalCents: number }, paymentIntentId: string) {
  const d = { id: "dp_1", object: "dispute", status, reason: "fraudulent", amount: o.totalCents, payment_intent: paymentIntentId };
  stripe.disputes.set(d.id, d);
  return signedEvent(`charge.dispute.${type}`, d);
}

/** Someone sent a refund from Stripe's dashboard, or Stripe tells us about one of ours. */
export const refundEvent = (type: string, o: { id: string; amount: number; intent: string }) => signedEvent(type, { id: o.id, object: "refund", status: "succeeded", amount: o.amount, payment_intent: o.intent, metadata: {} });

const sdk = new Stripe(TEST_ENV.STRIPE_SECRET_KEY);
let e = 0;
/** A webhook exactly as Stripe would sign it. */
export function signedEvent(type: string, object: object, o: { id?: string; account?: string; secret?: string; v2?: boolean } = {}) {
  const id = o.id ?? `evt_test_${++e}_${Date.now()}`;
  const payload = JSON.stringify(o.v2 ? { id, object: "v2.core.event", type, created: new Date().toISOString(), livemode: false, related_object: object } : { id, object: "event", type, created: Math.floor(Date.now() / 1000), livemode: false, ...(o.account && { account: o.account }), data: { object } });
  return { id, payload, signature: sdk.webhooks.generateTestHeaderString({ payload, secret: o.secret ?? SIGNED_BY.platform }) };
}
