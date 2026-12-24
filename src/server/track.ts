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

export const journeyOf = (q: { designId: string | null; projectId: string | null }): Journey => (q.designId ? "design" : q.projectId ? "brief" : "upload");
