import { randomUUID } from "node:crypto";
import { describeError } from "../lib/describe-error";
import { db, schema, type Conn } from "./db";

export const EVENTS = ["landing", "search", "design_view", "print_design", "upload_start", "upload_done", "quote_priced", "quote_manual", "bag_add", "checkout_start", "paid", "brief_start", "brief_sent", "proposal_accepted", "sell_start", "sell_submitted"] as const;
export const JOURNEYS = ["design", "upload", "brief", "sell", "offer", "none"] as const;
export type FunnelEvent = (typeof EVENTS)[number];
export type Journey = (typeof JOURNEYS)[number];

/** Records one step of a journey against an anonymous browser id. Never blocks or breaks the page. */
export async function track(visitorId: string | null, event: FunnelEvent, journey: Journey, quoteId?: string | null, conn: Conn = db): Promise<void> {
  if (!visitorId) return;
  try {
    await conn.insert(schema.funnelEvents).values({ visitorId, event, journey, quoteId: quoteId ?? null });
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", msg: "funnel event lost", event, error: describeError(e) }));
  }
}

type Step = { visitorId: string; event: FunnelEvent; journey: Journey };
let waiting: Step[] = [];
/** How many steps each address has sent this hour. One is as much as a whole university sends, the other is for a program that has many addresses. */
const EACH = 5000, AT_ONCE = 5000, HOUR = 3600_000;
let sent = new Map<string, number>(), since = 0;

/**
 * Counts what somebody did who only looks around. A crowd of them must not reach the database one by one, so this answers at once and writes
 * everything of the last second together. If the site stops in that second, those counts are lost, and nothing else.
 */
export function count(from: string, steps: Pick<Step, "event" | "journey">[], visit: string = randomUUID()): boolean {
  if (Date.now() - since > HOUR) { sent = new Map(); since = Date.now(); }
  const so = (sent.get(from) ?? 0) + steps.length;
  sent.set(from, so);
  if (so > EACH || waiting.length + steps.length > AT_ONCE) return false;
  if (!waiting.length) setTimeout(write, 1000);
  waiting.push(...steps.map((s) => ({ ...s, visitorId: visit })));
  return true;
}
async function write() {
  const now = waiting;
  waiting = [];
  await db.insert(schema.funnelEvents).values(now).catch((e) => console.warn(JSON.stringify({ level: "warn", msg: "funnel events lost", steps: now.length, error: describeError(e) })));
}

export const journeyOf = (q: { designId: string | null; projectId: string | null }): Journey => (q.designId ? "design" : q.projectId ? "brief" : "upload");
