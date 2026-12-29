import { sql } from "drizzle-orm";
import { db } from "../db";
import { env } from "../env";
import { LEFT_LYING } from "../jobs/queue";
import { refundNeedsUs } from "../payments/split";

const rows = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await db.execute<T>(q)).rows;
const one = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await rows<T>(q))[0];

/** Stripe lets an Australian business hold a customer's money for 90 days, so an order still open after 75 needs a decision. https://docs.stripe.com/connect/account-balances */
export const tooOld = sql.raw("orders.placed_at < now() - interval '75 days' and orders.status not in ('completed', 'cancelled', 'refunded')");

/** Everything waiting on a person, in the order it should be dealt with, with how long the oldest has waited. */
export async function workload() {
  const settled = sql.raw("('won', 'warning_closed', 'prevented')");
  const list = await rows<{ kind: string; n: number; since: Date | string | null }>(sql`
    select 'worker' as kind, count(*)::int as n, min(run_at) as since from jobs where ${LEFT_LYING}
    union all select 'disputes', count(*)::int, min(created_at) from disputes where status not in ${settled} and decision is null
    union all select 'refunds', count(*)::int, min(r.updated_at) from refunds r where ${refundNeedsUs("r")}
    union all select 'held', count(*)::int, min(r.created_at) from reports r where r.status = 'open' and r.order_id is not null
    union all select 'late', count(*)::int, min(dispatch_by::timestamptz) from orders where status in ('accepted', 'printing') and dispatch_by < (now() at time zone 'Australia/Sydney')::date
    union all select 'stuck', count(*)::int, min(o.updated_at) from orders o where (o.status in ('waitlisted', 'needs_customer') or (o.status = 'finding_maker' and o.updated_at < now() - interval '2 days')) and not exists (select 1 from reports r where r.order_id = o.id and r.status = 'open')
    union all select 'makers', count(*)::int, min(updated_at) from makers where status = 'pending_review'
    union all select 'printers', count(*)::int, min(p.updated_at) from printers p join makers m on m.id = p.maker_id where p.verification = 'pending' and p.status <> 'retired' and m.status = 'active'
    union all select 'designers', count(*)::int, min(updated_at) from designers where status = 'pending_review'
    union all select 'designs', count(*)::int, min(created_at) from designs where status = 'pending_review'
    union all select 'reports', count(*)::int, min(created_at) from reports where status = 'open' and order_id is null
    union all select 'transfers', count(*)::int, min(created_at) from transfers where status = 'failed'
    union all select 'takebacks', count(*)::int, min(updated_at) from transfers where sent_cents > amount_cents and error is not null
    union all select 'old', count(*)::int, min(placed_at) from orders where ${tooOld}
    union all select 'jobs', count(*)::int, min(finished_at) from jobs where status = 'dead' and kind <> 'payment.refund'
    union all select 'emails', count(*)::int, min(updated_at) from emails where status in ('failed', 'bounced') and updated_at > now() - interval '14 days'
    union all select 'unpaid', count(*)::int, min(created_at) from transfers where status = 'blocked' and blocked_reason like 'Payout%'
    union all select 'payouts', count(*)::int, min(p.created_at) from payouts p where p.status = 'failed' and not exists (select 1 from payouts l where l.payout_account_id = p.payout_account_id and l.status = 'paid' and l.created_at > p.created_at)`);
  return list.map((r) => ({ kind: r.kind as WorkKind, n: r.n, hours: r.since ? Math.max(0, Math.floor((Date.now() - new Date(r.since).getTime()) / 3_600_000)) : null }));
}
export type WorkKind = "worker" | "disputes" | "refunds" | "held" | "late" | "stuck" | "makers" | "printers" | "designers" | "designs" | "reports" | "transfers" | "takebacks" | "old" | "jobs" | "emails" | "unpaid" | "payouts";

/** Money over a period, from settled records only. Simulated payments are counted apart from real ones. */
export const takings = (days: number) => one<{ paid: string; refunded: string; commission: string; orders: string; simulated: string }>(sql`
  select coalesce(sum(p.amount_cents) filter (where p.provider = 'stripe'), 0) as paid, coalesce(sum(p.refunded_cents) filter (where p.provider = 'stripe'), 0) as refunded,
    (select coalesce(sum(t.commission_cents), 0) from transfers t where t.provider = 'stripe' and t.status <> 'reversed' and t.created_at > now() - make_interval(days => ${days})) as commission,
    (select count(*) from orders o where o.placed_at > now() - make_interval(days => ${days})) as orders,
    coalesce(sum(p.amount_cents) filter (where p.provider = 'simulated'), 0) as simulated
  from payments p where p.status in ('succeeded', 'partially_refunded', 'refunded') and p.paid_at > now() - make_interval(days => ${days})`);

/** How many separate visits, or browsers once they did something, reached each step of each journey. */
export const funnel = (days: number) => rows<{ journey: string; event: string; visitors: string }>(sql`
  select journey, event, count(*) as visitors from (select distinct journey, event, visitor_id from funnel_events where created_at > now() - make_interval(days => ${days})) once group by journey, event`);

/** Which outside services are connected, judged from settings alone. Never claims one works untested. */
export function connections() {
  const e = env();
  return [
    { name: "Stripe", on: e.PAYMENTS === "stripe" && !!e.STRIPE_SECRET_KEY, mode: e.PAYMENTS === "simulated" ? "Simulated. No money moves." : e.STRIPE_SECRET_KEY?.startsWith("sk_test") || e.STRIPE_SECRET_KEY?.startsWith("rk_test") ? "Test mode" : e.STRIPE_SECRET_KEY ? "Live" : "Not connected. Nobody can pay.", needs: "PAYMENTS=stripe, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRETS" },
    { name: "Resend", on: !!e.RESEND_API_KEY, mode: e.RESEND_API_KEY ? "Sending" : "Not connected. Emails are written and held, not sent.", needs: "RESEND_API_KEY, RESEND_WEBHOOK_SECRET, EMAIL_FROM, SUPPORT_EMAIL" },
    { name: "Australia Post", on: !!e.AUSPOST_API_KEY, mode: e.AUSPOST_API_KEY ? "Live postage prices are offered next to makers' own" : "Not connected. Only prices makers set themselves are offered.", needs: "AUSPOST_API_KEY" },
    { name: "File storage", on: e.STORAGE_DRIVER === "s3", mode: e.STORAGE_DRIVER === "s3" ? "S3-compatible bucket" : "This server's own disk", needs: "STORAGE_DRIVER=s3 and the S3_ settings" },
  ];
}

export const jobHealth = () => rows<{ kind: string; queued: string; running: string; dead: string; oldest: Date | null }>(sql`
  select kind, count(*) filter (where status = 'queued' and run_at <= now()) as queued, count(*) filter (where status = 'running') as running, count(*) filter (where status = 'dead') as dead,
    min(run_at) filter (where status = 'queued' and run_at <= now()) as oldest from jobs group by kind order by kind`);
