import { and, eq, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { schema, type Conn } from "../db";
import { anySize, findPrinters, type Candidate } from "../matching/query";
import type { Quote } from "../quotes/service";
import { pointOf, type Order } from "./core";

const A = schema.assignments;

/** They said no, pulled out, or our team moved the job off them. Never asked about the same order again. */
export const REFUSED = sql<boolean>`(${A.status} in ('declined', 'cancelled_by_maker') or (${A.status} = 'withdrawn' and ${A.reason} is not null))`;
/** Offers since the order was placed, or since a person last sent it round again. */
export const thisRound = (orderId: string) => and(eq(A.orderId, orderId), sql`${A.createdAt} > coalesce((select max(e.created_at) from order_events e where e.order_id = ${orderId} and e.actor in ('staff', 'customer') and e.to_status = 'finding_maker'), '-infinity')`)!;

/**
 * Why a paid order is not with a maker. Worked out again whenever somebody looks and never stored, so a page cannot go on
 * saying something that has stopped being true. The last three are about a price one maker worked out by hand.
 */
export type Stuck =
  | { why: "price" } // Others can make it, but not for what was paid.
  | { why: "nobody" } // Nobody who can make it is free.
  | { why: "asked"; asked: number } // As many as we ask before telling the customer have passed on it.
  | { why: "theirs"; maker: string } // The maker whose price it is will not make it, or may not any more.
  | { why: "slow"; maker: string } // They have not taken it.
  | { why: "away"; maker: string }; // They are paused, or out of that plastic.

/** The customer has to choose. The others only take time. */
export const DECIDES: Stuck["why"][] = ["price", "theirs", "slow"];

type Hand = { maker: string } & ({ can: "now"; c: Candidate } | { can: "no" | "slow" | "away" });

/** A price a maker worked out by hand is that maker's promise and nobody else's. Says whether they can take the order. Null when the slicer priced it. */
export async function handPriced(conn: Conn, o: Order, q: Quote): Promise<Hand | null> {
  if (q.basis !== "manual") return null;
  const P = schema.printers, M = schema.makers;
  const [who] = await conn.select({ maker: M.displayName, works: M.status, printer: P.status, checked: P.verification }).from(P).innerJoin(M, eq(M.id, P.makerId)).where(eq(P.id, q.printerId!));
  const offers = await conn.select({ refused: REFUSED, slow: sql<boolean>`${A.status} = 'expired' and ${thisRound(o.id)}` }).from(A).where(eq(A.orderId, o.id));
  const { maker } = who;
  if (["draft", "suspended"].includes(who.works) || who.printer === "retired" || who.checked === "rejected" || offers.some((a) => a.refused)) return { maker, can: "no" };
  if (offers.some((a) => a.slow)) return { maker, can: "slow" };
  const [c] = await findPrinters({ need: anySize(q.materialId), printerId: q.printerId!, method: o.delivery, from: pointOf(o), ignoreCapacity: true, limit: 1 }, conn);
  return c ? { maker, can: "now", c } : { maker, can: "away" };
}

const quoteOf = async (conn: Conn, o: Order) => (await conn.select().from(schema.quotes).where(eq(schema.quotes.id, o.quoteId!)))[0];

/** Why this order is stuck. Null when it is not. */
export async function whyStuck(conn: Conn, o: Order): Promise<Stuck | null> {
  if (o.kind !== "print" || (o.status !== "needs_customer" && o.status !== "waitlisted")) return null;
  const hand = await handPriced(conn, o, await quoteOf(conn, o));
  if (hand) return { why: hand.can === "no" ? "theirs" : o.status === "waitlisted" ? "away" : "slow", maker: hand.maker };
  if (o.status === "needs_customer") return { why: "price" };
  const round = await conn.select({ makerId: A.makerId }).from(A).where(thisRound(o.id));
  return round.length >= POLICY.maxOffers ? { why: "asked", asked: new Set(round.map((r) => r.makerId)).size } : { why: "nobody" };
}

/** How the history goes on after a maker drops out. A price worked out by hand cannot go to the next one. */
export const andNext = async (conn: Conn, o: Order) => ((await quoteOf(conn, o)).basis === "manual" ? "" : ", so we are asking the next nearest maker");

/** What the customer reads when we run out of makers: in the history, and in the email. */
export function sayStuck(s: Stuck, title: string, one: boolean): { log: string; subject: string; body: string[] } {
  const choice = `Your choice needed on ${title}`, list = `${title} ${one ? "is" : "are"} on the waiting list`, it = one ? "it" : "them", backout = "If you would rather not wait, cancel for a full refund at any time.";
  switch (s.why) {
    case "price": return {
      log: `Other makers can print ${one ? "this" : "everything in this parcel"}, but none for the price you paid. You choose what happens next.`, subject: choice,
      body: ["The makers we asked could not take this job. Others nearby could do it, but not for the price you paid, and we will not charge you more.", "You can wait for a maker at your price, or cancel and get all your money back."],
    };
    case "nobody": return {
      log: one ? "No compatible maker is free right now. We check again whenever one becomes available." : "No maker who can print everything in this parcel is free right now. We check again whenever one becomes available.", subject: list,
      body: ["No maker with a compatible printer can take this right now. We will offer your order to the next one who comes free, at the price you paid.", backout],
    };
    case "asked": return {
      log: `We asked ${s.asked} makers and none could take ${it}. We keep offering ${it} to others as they come free.`, subject: list,
      body: [`We asked ${s.asked} makers and none of them could take ${it}. We keep offering ${it} to others as they come free, at the price you paid, and our team can see that you are waiting.`, backout],
    };
    case "theirs": return {
      log: `${s.maker} cannot print this. The price was theirs, so nobody else can take it on.`, subject: choice,
      body: [`We are sorry. ${s.maker} cannot print this after all. They worked the price out themselves, so we cannot give the job to somebody else.`, "Cancel it on your order page and you get all your money back. From there you can also ask other makers for a price."],
    };
    case "slow": return {
      log: `${s.maker} did not answer in time. You choose what happens next.`, subject: choice,
      body: [`${s.maker} did not answer in time. They worked the price out themselves, so we cannot give the job to somebody else.`, "You can ask them again, or cancel and get all your money back."],
    };
    case "away": return {
      log: `${s.maker} is away at the moment. We ask them as soon as they are back.`, subject: list,
      body: [`${s.maker} is away at the moment. They worked the price out themselves, so we cannot give the job to somebody else. We ask them as soon as they are back.`, backout],
    };
  }
}
