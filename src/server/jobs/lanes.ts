import type { JobKind, Takes } from "./queue";

/** Every kind there is. Leaving one out does not compile. */
const KINDS: Record<JobKind, true> = {
  "model.analyse": true, "slice.run": true, "order.offer": true, "order.offer-expired": true, "order.auto-complete": true, "email.send": true, "payment.transfer": true,
  "payment.refund": true, "payment.balance": true, "webhook.process": true, "design.sync": true, "waitlist.check": true, "quote.ask": true, "data.tidy": true, "storage.remove": true,
};

/** What `WORKER_KINDS` asks for. Empty means everything, the same as leaving it out. */
export function kindsFrom(setting: string | undefined): JobKind[] | undefined {
  const names = (setting ?? "").split(",").map((s) => s.trim()).filter(Boolean), unknown = names.filter((n) => !(n in KINDS));
  if (unknown.length) throw new Error(`WORKER_KINDS names work that does not exist: ${unknown.join(", ")}. Choose from ${Object.keys(KINDS).join(", ")}.`);
  return names.length ? (names as JobKind[]) : undefined;
}

/** These can keep a lane busy for minutes. */
const SLOW: JobKind[] = ["model.analyse", "slice.run", "design.sync"];

/**
 * What each lane of a worker takes on. One lane more than asked for does only quick work, so a payment, an offer or an
 * email never waits for the slicer. And one slow lane leaves work nobody is waiting for alone, so a customer's file can start at once.
 */
export function lanesFor(slots: number, only?: JobKind[]): Takes[] {
  const lanes: Takes[] = Array.from({ length: slots }, (_, n) => ({ only, background: n > 0 || slots === 1 }));
  return !only || only.some((k) => !SLOW.includes(k)) ? [...lanes, { only, except: SLOW }] : lanes;
}
