import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { BRAND, LEGAL, POLICY } from "../../config";
import { oneLine, withoutLinks } from "../../lib/typed";
import { db, schema, type Conn } from "../db";
import { env } from "../env";
import { enqueue, TooFast } from "../jobs/queue";
import { spend } from "../limits";

type EmailKind =
  | "verify-email" | "welcome" | "reset-password" | "move-email" | "email-moved" | "account-closed"
  | "order-paid" | "maker-new-order" | "order-accepted" | "order-reassigned" | "order-waitlisted" | "order-needs-decision"
  | "order-printing" | "order-dispatched" | "order-ready" | "order-delivered" | "order-cancelled" | "maker-order-withdrawn"
  | "refund-requested" | "refund-decided" | "refund-paid" | "provider-refunded" | "review-invite" | "payout-sent" | "payout-blocked" | "payout-failed"
  | "request-received" | "designer-invited" | "quote-received" | "quote-accepted" | "design-delivered" | "design-changes" | "design-approved" | "design-handed-back" | "brief-nobody"
  | "school-email" | "manual-quote-asked" | "manual-quote-answered" | "manual-quote-none" | "waitlist-match" | "new-message" | "listing-reviewed" | "provider-reviewed" | "bag-reminder"
  | "refund-bounced" | "staff-dispute" | "staff-refund" | "staff-payment" | "staff-balance" | "staff-disk" | "staff-backup" | "staff-safety";

/** Emails whose link is as good as a password. */
export const HOLDS_A_KEY = new Set<string>(["reset-password", "verify-email", "move-email", "school-email"]);

/**
 * Emails that go to an address before anything shows that whoever typed it can read it. Anybody could use these to write
 * to strangers in our name, so one address gets only so many a day.
 */
const TO_TYPED = new Set<EmailKind>(["verify-email", "move-email", "request-received", "quote-received", "brief-nobody", "manual-quote-answered", "manual-quote-none", "waitlist-match", "bag-reminder", "school-email"]);

/**
 * Nearly every email repeats something that somebody else typed: a name, a title, a message. It comes from us, so a link in it looks
 * like ours, and it could go to a page that asks for a password. So the only links are the ones we put there ourselves. What staff
 * write is ours, and the one about a school names it on purpose and has cleaned the rest already.
 */
const OURS = new Set<EmailKind>(["provider-reviewed", "listing-reviewed", "refund-decided", "school-email"]);

/** Stands where an address used to be. */
export const GONE = "closed@account.invalid";
/** The last email somebody gets. After it there is no reason left to know where it went. */
const LAST: EmailKind = "account-closed", FORGET = { toEmail: GONE, html: "", textBody: "Removed when the account was closed." };

export type EmailContent = {
  kind: EmailKind;
  to: string;
  subject: string;
  /** Plain paragraphs. A `[label, value]` pair becomes a row in a small table. */
  body: (string | [string, string][])[];
  action?: { label: string; url: string };
  /** Small print: why they got this, and a way to make it stop. */
  foot?: { text: string; link: { label: string; url: string } };
  /** One email per key, however many times the code that sends it runs. */
  dedupeKey: string;
  orderId?: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Who is writing, and where to reach them. */
const sender = () => [LEGAL.name || BRAND.name, LEGAL.abn && `ABN ${LEGAL.abn}`, LEGAL.address, env().SUPPORT_EMAIL].filter(Boolean).join(", ");

function render(c: Pick<EmailContent, "subject" | "body" | "action" | "foot">): { html: string; text: string } {
  const small = "color:#555;font-size:14px;margin:0 0 8px";
  const rows = (r: [string, string][]) => `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;border-top:1px solid #111">${r.map(([k, v]) => `<tr><td style="padding:8px 12px 8px 0;border-bottom:1px solid #d9d9d6;color:#555">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #d9d9d6;text-align:right">${esc(v)}</td></tr>`).join("")}</table>`;
  const html = `<!doctype html><html lang="en-AU"><body style="margin:0;background:#fff;color:#111;font:16px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:32px 20px"><p style="font-weight:700;font-size:20px;margin:0 0 28px">${BRAND.name}</p><h1 style="font-size:24px;line-height:1.25;margin:0 0 16px">${esc(c.subject)}</h1>${c.body.map((b) => (typeof b === "string" ? `<p style="margin:0 0 16px">${esc(b)}</p>` : rows(b))).join("")}${c.action ? `<p style="margin:24px 0"><a href="${esc(c.action.url)}" style="display:inline-block;background:#ffc800;color:#111;font-weight:700;text-decoration:none;padding:13px 20px;border-radius:5px">${esc(c.action.label)}</a></p><p style="${small};word-break:break-all">Or open ${esc(c.action.url)}</p>` : ""}<div style="margin-top:36px;padding-top:16px;border-top:1px solid #d9d9d6">${c.foot ? `<p style="${small}">${esc(c.foot.text)} <a href="${esc(c.foot.link.url)}" style="color:#111">${esc(c.foot.link.label)}</a></p>` : ""}<p style="${small}">Sent by ${esc(sender())}</p></div></div></body></html>`;
  const text = [c.subject, ...c.body.map((b) => (typeof b === "string" ? b : b.map(([k, v]) => `${k}: ${v}`).join("\n"))), ...(c.action ? [`${c.action.label}: ${c.action.url}`] : []), ...(c.foot ? [`${c.foot.text} ${c.foot.link.label}: ${c.foot.link.url}`] : []), `Sent by ${sender()}`].join("\n\n");
  return { html, text };
}

/** Whether emails really go out. Pages use this so they never promise an email that will not arrive. */
export const emailLive = () => !!env().RESEND_API_KEY;

/**
 * Writes the email in the same transaction as the change it reports. Without a Resend key it is
 * stored as "held": visible to staff, and never described as sent. Returns false if they have been told this before.
 */
export async function sendEmail(conn: Conn, given: EmailContent): Promise<boolean> {
  const plain = OURS.has(given.kind) ? (s: string) => s : withoutLinks;
  const c = { ...given, subject: plain(oneLine(given.subject)), body: given.body.map((b) => (typeof b === "string" ? plain(b) : b.map(([k, v]) => [k, plain(v)] as [string, string]))) };
  if (TO_TYPED.has(c.kind) && (await spend(`mail-to:${c.to.toLowerCase()}`, 1, 86_400, conn)) > POLICY.mailsToTyped) return false;
  const { html, text } = render(c);
  const live = emailLive();
  const [row] = await conn.insert(schema.emails).values({
    kind: c.kind, toEmail: c.to, subject: c.subject, html, textBody: text, dedupeKey: c.dedupeKey, orderId: c.orderId, status: live ? "queued" : "held",
  }).onConflictDoNothing().returning({ id: schema.emails.id });
  if (row && live) await enqueue(conn, "email.send", { emailId: row.id }, { dedupeKey: `email:${row.id}`, maxAttempts: 6 });
  return !!row;
}

/** Puts something that cannot wait in the support inbox, because nobody watches the staff pages all day. */
export async function tellStaff(conn: Conn, e: Pick<EmailContent, "kind" | "dedupeKey" | "orderId" | "subject" | "body" | "action">): Promise<void> {
  const inbox = env().SUPPORT_EMAIL;
  if (inbox) await sendEmail(conn, { ...e, to: inbox });
}

/** Job: hand one email to Resend. Throws to retry; a refusal that will not change is recorded as failed. */
export async function deliverEmail(emailId: string, fetcher: typeof fetch = fetch): Promise<void> {
  const [m] = await db.select().from(schema.emails).where(eq(schema.emails.id, emailId));
  const key = env().RESEND_API_KEY;
  if (!m || !key || !["queued", "held"].includes(m.status)) return;
  await db.update(schema.emails).set({ attempts: m.attempts + 1 }).where(eq(schema.emails.id, emailId));
  // For a day Resend answers a key it knows with its first success and sends nothing. That is what we want when an answer got
  // lost. A message it took and then could not deliver needs a key of its own, or sending it again would do nothing.
  const once = m.providerId ? `${m.dedupeKey}:${m.providerId}` : m.dedupeKey;
  const r = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "idempotency-key": once.slice(0, 256) },
    body: JSON.stringify({ from: env().EMAIL_FROM, to: [m.toEmail], ...(env().SUPPORT_EMAIL && { reply_to: env().SUPPORT_EMAIL }), subject: m.subject, html: m.html, text: m.textBody }),
    signal: AbortSignal.timeout(15_000),
  });
  const reply = await r.text();
  if (r.ok) {
    // A link that signs someone in should not sit in a table staff can read.
    const wipe = m.kind === LAST ? FORGET : HOLDS_A_KEY.has(m.kind) ? { html: "", textBody: "Removed after sending because it held a private link." } : {};
    await db.update(schema.emails).set({ ...wipe, status: "sent", providerId: (JSON.parse(reply) as { id: string }).id, sentAt: new Date(), lastError: null }).where(eq(schema.emails.id, emailId));
    return;
  }
  const lastError = `${r.status}: ${reply.slice(0, 500)}`;
  const retry = r.status === 429 || r.status >= 500 || r.status === 409;
  await db.update(schema.emails).set({ lastError, ...(!retry && { status: "failed" as const, ...(m.kind === LAST && FORGET) }) }).where(eq(schema.emails.id, emailId));
  // On a busy day there are more emails than Resend takes in a second. Those behind this one wait as well.
  if (r.status === 429) throw new TooFast(`Resend ${lastError}`, Math.min(3600, Math.max(1, Number(r.headers.get("retry-after")) || 2)));
  if (retry) throw new Error(`Resend ${lastError}`);
}

/** Checks a Resend (Svix) webhook signature. */
export function verifyResend(headers: Headers, body: string, now = Date.now()): boolean {
  const secret = env().RESEND_WEBHOOK_SECRET;
  const [id, ts, sigs] = ["svix-id", "svix-timestamp", "svix-signature"].map((h) => headers.get(h));
  if (!secret || !id || !ts || !sigs || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const want = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${ts}.${body}`).digest();
  return sigs.split(" ").some((s) => {
    const got = Buffer.from(s.split(",")[1] ?? "", "base64");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

type EmailEvent = { type: string; data: { email_id: string; bounce?: { message?: string }; suppressed?: { message?: string }; failed?: { reason?: string } } };
export async function recordEmailEvent({ type, data }: EmailEvent): Promise<void> {
  // "Suppressed" means Resend did not even try, because that address bounced or complained before.
  const status = ({ "email.delivered": "delivered", "email.bounced": "bounced", "email.suppressed": "bounced", "email.complained": "bounced", "email.failed": "failed" } as const)[type];
  if (!status) return;
  const why = type === "email.complained" ? "It arrived, and they marked it as spam. Resend sends nothing more to this address." : (data.bounce?.message ?? data.suppressed?.message ?? data.failed?.reason ?? null);
  // Events can arrive out of order. A bounce is final.
  await db.update(schema.emails).set({ status, lastError: why }).where(and(eq(schema.emails.providerId, data.email_id), inArray(schema.emails.status, ["sent", "delivered"])));
}

/** In-app notice for people with an account. */
export async function notify(conn: Conn, userId: string | null | undefined, n: { title: string; body?: string; href: string }): Promise<void> {
  if (userId) await conn.insert(schema.notifications).values({ userId, title: n.title, body: n.body ?? "", href: n.href });
}
