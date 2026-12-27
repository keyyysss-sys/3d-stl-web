import { createServer, type Server } from "node:http";
import Stripe from "stripe";
import { SIGNED_BY, TEST_ENV } from "./settings";

type Call = { method: string; path: string; query: URLSearchParams; body: Record<string, string>; json: unknown; key: string | undefined };
type Moved = { id: string; amount: number; amount_reversed: number; destination: string; transfer_group: string; metadata: Record<string, string> };
type Back = { id: string; amount: number; status: string; payment_intent: string; metadata: Record<string, string> };

/** What Stripe says when it has looked at a request and will not do it. */
class No extends Error {
  constructor(message: string, readonly code?: string, readonly type = "invalid_request_error") {
    super(message);
  }
}

/** Answers like Stripe over real HTTP, so the SDK's own encoding, headers and retries are exercised. */
export class FakeStripe {
  calls: Call[] = [];
  sessions = new Map<string, { id: string; status: string; amount: number; checkoutId: string; email: string; /** Done with the page, but the money comes later, as with a bank debit. */ unpaid?: boolean }>();
  accounts = new Map<string, { transfers: string; payouts: string }>();
  /** Where each dispute stands, whatever the messages about it say. */
  disputes = new Map<string, { id: string; status: string; [k: string]: unknown }>();
  transfers = new Map<string, Moved>();
  refunds = new Map<string, Back>();
  refundStatus: "succeeded" | "pending" = "succeeded";
  /** Our own balance. Payments to makers come out of what is available, and are turned down when that is too little. */
  balance = { available: 0, pending: 0, payouts: "manual" };
  /** Turns down the next request to each of these addresses, once. */
  refuse: { path: RegExp; message: string }[] = [];
  /** How many of the next answers never reach us, although the work was done. */
  lose = 0;
  /** Nothing gets through at all. */
  down = false;
  /** Runs once while the next transfer or refund is on its way, before Stripe answers. */
  onTransfer: (() => PromiseLike<unknown>) | null = null;
  onRefund: ((r: Back) => PromiseLike<unknown>) | null = null;
  private seen = new Map<string, { asked: string; status: number; out: string }>();
  private n = 0;
  private server?: Server;

  /** An empty account with plenty in it. */
  reset() {
    this.calls = [];
    for (const kept of [this.sessions, this.accounts, this.disputes, this.transfers, this.refunds]) kept.clear();
    this.refundStatus = "succeeded";
    this.balance = { available: 1_000_000, pending: 0, payouts: "manual" };
    this.refuse = [];
    this.lose = 0;
    this.down = false;
    this.onTransfer = this.onRefund = null;
  }
  /** Stripe only remembers keys for a day or so. */
  forgetKeys = () => this.seen.clear();

  async start() {
    this.server = createServer((req, res) => {
      if (this.down) return void req.socket.destroy();
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c)).on("end", async () => {
        const raw = Buffer.concat(chunks).toString();
        const isJson = String(req.headers["content-type"]).includes("json");
        const { pathname: path, searchParams: query } = new URL(req.url!, "http://stripe.test");
        const key = req.headers["idempotency-key"] as string | undefined;
        const call: Call = { method: req.method!, path, query, body: isJson ? {} : Object.fromEntries(new URLSearchParams(raw)), json: isJson && raw ? JSON.parse(raw) : null, key };
        this.calls.push(call);
        const during = path === "/v1/transfers" && req.method === "POST" ? this.onTransfer : null;
        if (during) {
          this.onTransfer = null;
          await during();
        }
        // The first answer to a key is kept and repeated, a refusal as much as a success, and a key only ever fits one request.
        // https://docs.stripe.com/api/idempotent_requests
        const asked = `${path} ${raw}`, before = key ? this.seen.get(key) : undefined;
        let status = 200, out: string;
        const refusal = (e: No) => JSON.stringify({ error: { type: e.type, code: e.code, message: e.message } });
        if (before && before.asked !== asked) {
          status = 400;
          out = refusal(new No("Keys for idempotent requests can only be used with the same parameters they were first used with.", undefined, "idempotency_error"));
        } else if (before) ({ status, out } = before);
        else {
          try {
            const i = this.refuse.findIndex((r) => req.method === "POST" && r.path.test(path));
            if (i >= 0) throw new No(this.refuse.splice(i, 1)[0].message);
            out = JSON.stringify(this.answer(call));
          } catch (e) {
            status = 400;
            out = refusal(e instanceof No ? e : new No((e as Error).message));
          }
          if (key) this.seen.set(key, { asked, status, out });
        }
        if (path === "/v1/refunds" && req.method === "POST" && status === 200 && this.onRefund) {
          const tell = this.onRefund;
          this.onRefund = null;
          await tell(this.refunds.get(JSON.parse(out).id)!);
        }
        if (this.lose > 0 && req.method === "POST") {
          this.lose--;
          req.socket.destroy();
          return;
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
    const id = (p: string) => `${p}_test_${++this.n}`, list = (data: unknown[]) => ({ object: "list", url: c.path, has_more: false, data });
    const metadata = () => Object.fromEntries(Object.entries(c.body).flatMap(([k, v]) => { const m = /^metadata\[(.+)\]$/.exec(k); return m ? [[m[1], v]] : []; }));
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
        if (s.status !== "open") throw new No(`This Session's status is ${s.status}; only open sessions can be expired.`);
        s.status = "expired";
      }
      const paid = s.status === "complete";
      return { id: s.id, object: "checkout.session", status: s.status, payment_status: paid && !s.unpaid ? "paid" : "unpaid", amount_total: s.amount, livemode: false, payment_intent: paid ? { id: s.id.replace("cs_", "pi_"), object: "payment_intent", latest_charge: s.id.replace("cs_", "ch_") } : null };
    }
    const pi = /^\/v1\/payment_intents\/(.+)$/.exec(c.path);
    if (pi) return { id: pi[1], object: "payment_intent", latest_charge: pi[1].replace("pi_", "ch_") };
    const dp = /^\/v1\/disputes\/(.+)$/.exec(c.path);
    if (dp) return this.disputes.get(dp[1]);

    if (c.path === "/v1/refunds" && c.method === "GET") return list([...this.refunds.values()].filter((r) => r.payment_intent === c.query.get("payment_intent")).map((r) => ({ object: "refund", ...r })));
    if (c.path === "/v1/refunds") {
      const r: Back = { id: id("re"), amount: Number(c.body.amount), status: this.refundStatus, payment_intent: c.body.payment_intent, metadata: metadata() };
      this.refunds.set(r.id, r);
      this.balance.available -= r.amount;
      return { object: "refund", ...r };
    }
    if (c.path === "/v1/transfers" && c.method === "GET") return list([...this.transfers.values()].filter((t) => t.transfer_group === c.query.get("transfer_group")).map((t) => ({ object: "transfer", ...t })));
    if (c.path === "/v1/transfers") {
      const t: Moved = { id: id("tr"), amount: Number(c.body.amount), amount_reversed: 0, destination: c.body.destination, transfer_group: c.body.transfer_group, metadata: metadata() };
      if (t.amount > this.balance.available) throw new No("You have insufficient available funds in your Stripe account.", "balance_insufficient");
      this.transfers.set(t.id, t);
      this.balance.available -= t.amount;
      return { object: "transfer", ...t };
    }
    const moved = /^\/v1\/transfers\/([^/]+)(\/reversals)?$/.exec(c.path);
    if (moved) {
      const t = this.transfers.get(moved[1])!;
      if (moved[2]) {
        const amount = Number(c.body.amount);
        if (amount > t.amount - t.amount_reversed) throw new No("You cannot reverse more than what is left of this transfer.");
        t.amount_reversed += amount;
        this.balance.available += amount;
        return { id: id("trr"), object: "transfer_reversal", amount, transfer: t.id };
      }
      return { object: "transfer", ...t };
    }
    if (c.path === "/v1/balance") return { object: "balance", livemode: false, available: [{ currency: "aud", amount: this.balance.available }], pending: [{ currency: "aud", amount: this.balance.pending }] };
    if (c.path === "/v1/balance_settings") return { object: "balance_settings", payments: { payouts: { schedule: { interval: this.balance.payouts }, status: "enabled" } } };

    if (c.path === "/v2/core/accounts") {
      const a = id("acct");
      this.accounts.set(a, { transfers: "pending", payouts: "pending" });
      return this.account(a);
    }
    const acct = /^\/v2\/core\/accounts\/(.+)$/.exec(c.path);
    if (acct) return this.account(acct[1]);
    if (c.path === "/v2/core/account_links") return { object: "v2.core.account_link", url: "https://connect.stripe.test/setup" };
    throw new No(`Unhandled ${c.method} ${c.path}`);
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
export const refundEvent = (type: string, o: { id: string; amount: number; intent: string; status?: string; reason?: string; metadata?: Record<string, string> }) =>
  signedEvent(type, { id: o.id, object: "refund", status: o.status ?? "succeeded", amount: o.amount, payment_intent: o.intent, metadata: o.metadata ?? {}, ...(o.reason && { failure_reason: o.reason }) });

const sdk = new Stripe(TEST_ENV.STRIPE_SECRET_KEY);
let e = 0;
/** A webhook exactly as Stripe would sign it. */
export function signedEvent(type: string, object: object, o: { id?: string; account?: string; secret?: string; v2?: boolean; live?: boolean } = {}) {
  const id = o.id ?? `evt_test_${++e}_${Date.now()}`;
  const payload = JSON.stringify(o.v2 ? { id, object: "v2.core.event", type, created: new Date().toISOString(), livemode: false, related_object: object } : { id, object: "event", type, created: Math.floor(Date.now() / 1000), livemode: !!o.live, ...(o.account && { account: o.account }), data: { object } });
  return { id, payload, signature: sdk.webhooks.generateTestHeaderString({ payload, secret: o.secret ?? SIGNED_BY.platform }) };
}
