import { sql } from "drizzle-orm";
import { db } from "../db";
import { env } from "../env";

const rows = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await db.execute<T>(q)).rows;
const one = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await rows<T>(q))[0];

/** Everything waiting on a person, in the order it should be dealt with. */
export const workload = () => one<Record<"disputes" | "refunds" | "stuck" | "late" | "makers" | "printers" | "designers" | "designs" | "reports" | "failed_emails" | "dead_jobs" | "blocked_transfers" | "failed_payouts", string>>(sql`
  select (select count(*) from disputes where status not in ('won', 'lost', 'warning_closed', 'prevented')) as disputes,
    (select count(*) from refunds where status in ('requested', 'failed')) as refunds,
    (select count(*) from orders where status in ('waitlisted', 'needs_customer') or (status = 'finding_maker' and updated_at < now() - interval '2 days')) as stuck,
    (select count(*) from orders where status in ('accepted', 'printing') and dispatch_by < to_char(now() at time zone 'Australia/Sydney', 'YYYY-MM-DD')) as late,
    (select count(*) from makers where status = 'pending_review') as makers,
    (select count(*) from printers p join makers m on m.id = p.maker_id where p.verification = 'pending' and p.status <> 'retired' and m.status in ('active', 'pending_review')) as printers,
    (select count(*) from designers where status = 'pending_review') as designers,
    (select count(*) from designs where status = 'pending_review') as designs,
    (select count(*) from reports where status = 'open') as reports,
    (select count(*) from emails where status in ('failed', 'bounced')) as failed_emails,
    (select count(*) from jobs where status = 'dead') as dead_jobs,
    (select count(*) from transfers where status in ('blocked', 'failed')) as blocked_transfers,
    (select count(*) from payouts where status = 'failed') as failed_payouts`);

/** Money over a period, from settled records only. Simulated payments are counted apart from real ones. */
export const takings = (days: number) => one<{ paid: string; refunded: string; commission: string; orders: string; simulated: string }>(sql`
  select coalesce(sum(p.amount_cents) filter (where p.provider = 'stripe'), 0) as paid, coalesce(sum(p.refunded_cents) filter (where p.provider = 'stripe'), 0) as refunded,
    (select coalesce(sum(t.commission_cents), 0) from transfers t where t.provider = 'stripe' and t.status <> 'reversed' and t.created_at > now() - make_interval(days => ${days})) as commission,
    (select count(*) from orders o where o.placed_at > now() - make_interval(days => ${days})) as orders,
    coalesce(sum(p.amount_cents) filter (where p.provider = 'simulated'), 0) as simulated
  from payments p where p.status in ('succeeded', 'partially_refunded', 'refunded') and p.paid_at > now() - make_interval(days => ${days})`);

/** How many separate browsers reached each step of each journey. */
export const funnel = (days: number) => rows<{ journey: string; event: string; visitors: string }>(sql`
  select journey, event, count(distinct visitor_id) as visitors from funnel_events where created_at > now() - make_interval(days => ${days}) group by journey, event`);

export const recentSearches = () => rows<{ day: string; n: string }>(sql`select to_char(created_at at time zone 'Australia/Sydney', 'YYYY-MM-DD') as day, count(*) as n from funnel_events where event = 'search' and created_at > now() - interval '30 days' group by 1 order by 1`);

/** Which outside services are connected, judged from settings alone. Never claims one works untested. */
export function connections() {
  const e = env();
  return [
    { name: "Stripe", on: e.PAYMENTS === "stripe" && !!e.STRIPE_SECRET_KEY, mode: e.PAYMENTS === "simulated" ? "Simulated. No money moves." : e.STRIPE_SECRET_KEY?.startsWith("sk_test") || e.STRIPE_SECRET_KEY?.startsWith("rk_test") ? "Test mode" : e.STRIPE_SECRET_KEY ? "Live" : "Not connected. Nobody can pay.", needs: "PAYMENTS=stripe, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_CONNECT_WEBHOOK_SECRET" },
    { name: "Resend", on: !!e.RESEND_API_KEY, mode: e.RESEND_API_KEY ? "Sending" : "Not connected. Emails are written and held, not sent.", needs: "RESEND_API_KEY, RESEND_WEBHOOK_SECRET, EMAIL_FROM" },
    { name: "Google address lookup", on: !!e.GOOGLE_MAPS_API_KEY, mode: e.GOOGLE_MAPS_API_KEY ? "Street addresses are located exactly" : "Not connected. Distances start from the middle of the suburb.", needs: "GOOGLE_MAPS_API_KEY" },
    { name: "Australia Post", on: !!e.AUSPOST_API_KEY, mode: e.AUSPOST_API_KEY ? "Live postage prices are offered next to makers' own" : "Not connected. Only prices makers set themselves are offered.", needs: "AUSPOST_API_KEY" },
    { name: "File storage", on: e.STORAGE_DRIVER === "s3", mode: e.STORAGE_DRIVER === "s3" ? "S3-compatible bucket" : "This server's own disk", needs: "STORAGE_DRIVER=s3 and the S3_ settings" },
  ];
}

export const jobHealth = () => rows<{ kind: string; queued: string; running: string; dead: string; oldest: Date | null }>(sql`
  select kind, count(*) filter (where status = 'queued' and run_at <= now()) as queued, count(*) filter (where status = 'running') as running, count(*) filter (where status = 'dead') as dead,
    min(run_at) filter (where status = 'queued' and run_at <= now()) as oldest from jobs group by kind order by kind`);
