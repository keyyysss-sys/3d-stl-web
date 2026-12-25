import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { when } from "../../lib/format";
import { db, schema } from "../db";
import { sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import { onOffer } from "../files/listed";
import type { Viewer } from "../files/service";
import { repeatQuote, type Destination } from "../quotes/service";
import { O, site } from "./core";
import { titles } from "./parcel";

/**
 * Orders somebody started and never paid for. A reminder is an advertisement as far as the Spam Act goes, so it is
 * only for people who asked, there is one, and it says how to stop them. Its link works on any device, because
 * people start on a laptop and read their email on a phone.
 */
const { checkouts: C, quotes: Q } = schema;

const keyOf = (id: string) => createHmac("sha256", env().AUTH_SECRET).update(`unfinished:${id}`).digest("base64url").slice(0, 32);
const fits = (id: string, key: string) => { const a = Buffer.from(keyOf(id)), b = Buffer.from(key); return a.length === b.length && timingSafeEqual(a, b); };
export const unfinishedLink = (id: string) => site(`/unfinished/${id}/${keyOf(id)}`);

/** The prints in a payment that never happened, leaving out any they have ordered since and designs we no longer list. */
const leftBehind = async (id: string) =>
  (await db.select({ title: O.title, totalCents: O.totalCents, quote: Q }).from(O).innerJoin(Q, eq(Q.id, O.quoteId)).where(and(eq(O.checkoutId, id), onOffer(Q.designId))).orderBy(O.id)).filter((x) => x.quote.status !== "ordered");

async function open(id: string, key: string) {
  const [c] = /^[\da-f-]{36}$/.test(id) && fits(id, key) ? await db.select().from(C).where(eq(C.id, id)) : [];
  if (!c) throw new Refused("We could not find that. Unfinished orders are deleted after a while.", 404);
  return c;
}

/** What the page behind the link shows. Never who it belongs to, in case the email was passed on. */
export async function unfinished(id: string, key: string) {
  const c = await open(id, key);
  return { startedAt: c.createdAt, paid: c.status === "paid", reminders: c.remind, prints: (await leftBehind(id)).map((x) => ({ title: x.title, quantity: x.quote.quantity, totalCents: x.totalCents })) };
}

/** Puts the prints back in front of them, on whatever device this is. Returns the page to go to. */
export async function pickUp(viewer: Viewer, id: string, key: string, here: Destination | null): Promise<string> {
  const c = await open(id, key);
  const left = c.status === "paid" ? [] : await leftBehind(id);
  if (!left.length) throw new Refused(c.status === "paid" ? "You have ordered these already." : "What was in it has been ordered since, or is no longer listed.", 409);
  const ids: string[] = [];
  for (const x of left) ids.push(await repeatQuote(viewer, x.quote, here));
  if (ids.length === 1) return `/quote/${ids[0]}`;
  await db.update(Q).set({ baggedAt: new Date() }).where(inArray(Q.id, ids));
  return "/bag";
}

/** Withdraws every request for a reminder made with this address. Ticking the box again is a new request. */
export async function stopReminding(id: string, key: string): Promise<void> {
  const c = await open(id, key);
  await db.update(C).set({ remind: false }).where(and(sql`lower(${C.email}) = lower(${c.email})`, eq(C.remind, true)));
}

/** Runs every minute. Three hours is long enough to have left, and after a day it is too late to be useful. */
export async function remindUnfinished(now: Date): Promise<void> {
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600_000);
  // Whatever they did last is what counts: a later attempt was paid, is still open, or has its own box.
  const due = await db.select().from(C).where(and(
    eq(C.status, "expired"), eq(C.remind, true), lt(C.createdAt, ago(3)), gt(C.createdAt, ago(24)),
    sql`not exists (select 1 from checkouts later where lower(later.email) = lower(${C.email}) and later.created_at > ${C.createdAt})`,
    sql`not exists (select 1 from emails e where e.dedupe_key = 'bag-reminder:' || ${C.id}::text)`,
  )).limit(50);
  for (const c of due) {
    const left = await leftBehind(c.id);
    if (!left.length) continue;
    const names = titles(left), link = unfinishedLink(c.id);
    await sendEmail(db, {
      kind: "bag-reminder", to: c.email, dedupeKey: `bag-reminder:${c.id}`, subject: left.length === 1 ? `Still want ${names}?` : "Still want these prints?",
      body: [`You started to order ${names} and did not get to the end. Nothing was charged. Your settings are saved, so you can carry on where you stopped.`, "This is the only reminder we will send about it."],
      action: { label: "Carry on", url: link },
      foot: { text: `You asked for this when you typed your email at the payment step, ${when(c.createdAt)}.`, link: { label: "Stop reminders", url: `${link}?stop` } },
    });
  }
}
