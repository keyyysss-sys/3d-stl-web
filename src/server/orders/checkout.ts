import { describeError } from "../../lib/describe-error";
import { and, eq, inArray, ne } from "drizzle-orm";
import { POLICY } from "../../config";
import { humanCode, uuidv7 } from "../../lib/ids";
import { db, schema, type Conn } from "../db";
import type { ShipTo } from "../db/schema";
import type { State } from "../delivery/calendar";
import { Refused } from "../errors";
import { listedOf } from "../files/listed";
import type { Viewer } from "../files/service";
import { suburbPoint } from "../geo";
import { spend } from "../limits";
import { oversold } from "../matching/query";
import { payments, type Line } from "../payments/driver";
import { intoParcels } from "../quotes/parcels";
import { mustBeAble } from "../quotes/manual";
import { getQuotes, mustBeListed, refreshQuote, type Quote } from "../quotes/service";
import { day } from "../../lib/format";
import { closeCheckout, closeEarlierAttempts } from "./attempts";
import { hashToken, O, orderToken, site, type Order } from "./core";
import { add } from "./parcel";

export type Contact = { name: string; email: string; /** They asked for one email if they do not finish. */ remind?: boolean };

/** The total, or who prints it, changed between the page the customer saw and the moment they pressed pay. */
export class PriceChanged extends Refused {
  constructor(public totalCents: number, moved: { from: string; to: string; suburb: string }[] = []) {
    const [m] = moved;
    super(`${moved.length > 1 ? "Some of these prints have moved to another maker, because theirs cannot take them any more." : m ? `${m.from} cannot take this any more. This is now the price from ${m.to} in ${m.suburb}.` : "The total has changed since you opened this page."} Please check it and confirm again.`, 409);
  }
}

/** The maker's last place went to somebody else between working out the price and opening the payment page. */
class Taken extends Refused {
  constructor() {
    super("Many people are ordering at this moment, and somebody was quicker. You have not been charged. Please try again.", 409);
  }
}

export const PAYMENTS_OFF = "Card payments are not connected on this site yet, so nothing can be ordered or charged.";

type Draft = Pick<typeof O.$inferInsert, "kind" | "title" | "price" | "totalCents" | "platformFeeCents" | "quoteId" | "projectId" | "designerId" | "delivery" | "parcelId" | "shipTo" | "destLat" | "destLng" | "dispatchBy" | "arriveFrom" | "arriveTo"> & { line: Line };

export const CHANGED = "This changed while we were opening the payment page. You have not been charged. Please check it and try again.";

/**
 * Somebody can have the same print open twice: a second press of the button, or its price page in another tab. What they pay for has to be
 * what the price was for, so these must still be as they were read, and not on their way to being paid already.
 */
async function mustBeStill(tx: Conn, quotes: Quote[]): Promise<void> {
  const Q = schema.quotes, ids = quotes.map((q) => q.id);
  const now = new Map((await tx.select({ id: Q.id, updatedAt: Q.updatedAt }).from(Q).where(inArray(Q.id, ids)).orderBy(Q.id).for("update")).map((q) => [q.id, q.updatedAt.getTime()]));
  if (quotes.some((q) => now.get(q.id) !== q.updatedAt.getTime()) || (await tx.$count(O, and(inArray(O.quoteId, ids), ne(O.status, "cancelled"))))) throw new Refused(CHANGED, 409);
}

/** Saves the unpaid order, then opens a payment page for exactly that amount. `still` throws when what it is for has changed since it was read. */
export async function openCheckout(viewer: Viewer, contact: Contact, drafts: Draft[], back: string, quotes: Quote[], still: (tx: Conn) => Promise<void>): Promise<{ url: string }> {
  const driver = payments();
  if (!driver) throw new Refused(PAYMENTS_OFF, 503);
  if (!viewer.visitorId) throw new Refused("Please allow cookies so we can keep your order.");
  const totalCents = add(drafts, (d) => d.totalCents);
  // The first print in a parcel carries its postage, and "first" goes by id, so ids have to follow the order of the drafts.
  const ids = drafts.map(() => uuidv7()).sort();
  const expiresAt = new Date(Date.now() + POLICY.checkoutMinutes * 60_000);
  const checkoutId = uuidv7();
  const paymentId = uuidv7();
  await db.transaction(async (tx) => {
    await still(tx);
    await tx.insert(schema.checkouts).values({ id: checkoutId, visitorId: viewer.visitorId!, userId: viewer.userId, email: contact.email, name: contact.name, remind: contact.remind, totalCents, expiresAt });
    await tx.insert(O).values(drafts.map(({ line: _line, ...d }, n) => ({ ...d, id: ids[n], code: humanCode(d.kind === "print" ? "P" : "D"), checkoutId, visitorId: viewer.visitorId!, userId: viewer.userId, email: contact.email, customerName: contact.name, accessTokenHash: hashToken(orderToken(ids[n])) })));
    await tx.insert(schema.payments).values({ id: paymentId, checkoutId, provider: driver.name, amountCents: totalCents });
    // A price a maker gave by hand is theirs whatever else they have.
    if (await oversold(tx, quotes.flatMap((q) => (q.basis === "sliced" && q.printerId ? [q.printerId] : [])))) throw new Taken();
  });
  try {
    const s = await driver.createSession({ checkoutId, email: contact.email, lines: drafts.map((d) => d.line), successUrl: site(`/checkout/done?c=${checkoutId}`), cancelUrl: site(back), expiresAt, attempt: paymentId });
    await db.update(schema.payments).set({ sessionId: s.sessionId }).where(eq(schema.payments.id, paymentId));
    return { url: s.url };
  } catch (e) {
    await closeCheckout(checkoutId, "The payment page could not be opened.").catch(() => {});
    console.error(JSON.stringify({ level: "error", msg: "payment session failed", checkoutId, error: describeError(e) }));
    throw new Refused("We could not open the payment page. You have not been charged. Please try again.", 502);
  }
}

/** Prints whose maker had no room left, or stopped, since the customer saw the price. They chose somebody nearby and not just a sum, so they get to see who it is now. */
async function movedOn(before: Quote[], after: Quote[]): Promise<{ from: string; to: string; suburb: string }[]> {
  const pairs = after.flatMap((q, n) => (before[n].printerId && q.printerId && before[n].printerId !== q.printerId ? [[before[n].printerId, q.printerId] as const] : []));
  if (!pairs.length) return [];
  const P = schema.printers, M = schema.makers;
  const who = new Map((await db.select({ id: P.id, makerId: M.id, name: M.displayName, suburb: M.suburb }).from(P).innerJoin(M, eq(M.id, P.makerId)).where(inArray(P.id, pairs.flat()))).map((p) => [p.id, p]));
  return pairs.flatMap(([a, b]) => { const from = who.get(a)!, to = who.get(b)!; return from.makerId === to.makerId ? [] : [{ from: from.name, to: to.name, suburb: to.suburb ?? to.name }]; });
}

/**
 * A payment page keeps a place with a maker for every print on it. So this counts prints and not pages: otherwise one browser could make
 * every maker here look full without paying for anything.
 */
export async function askForPlaces(from: string, quoteIds: string[]): Promise<void> {
  const taken = await spend(`places:${from}`, new Set(quoteIds).size, POLICY.placeKeptMinutes * 60);
  if (taken > POLICY.placesAtOnce) throw new Refused(`A lot of prints went to the payment page from your internet connection just now. You have not been charged. Please try again in ${POLICY.placeKeptMinutes} minutes.`, 429);
}

type Buy = { quoteIds: string[]; contact: Contact; shipTo: ShipTo | null; agreedTotalCents: number };

/** Turns the bag into one payment. When somebody else has just taken the maker's last place, the next maker's price is worked out, and that one has to be agreed to as well. */
export async function checkoutQuotes(viewer: Viewer, i: Buy): Promise<{ url: string }> {
  for (let left = 4; ; left--) {
    try {
      return await buy(viewer, i);
    } catch (e) {
      if (!(e instanceof Taken) || !left) throw e;
    }
  }
}

/** Prices are worked out again on the server first. */
async function buy(viewer: Viewer, i: Buy): Promise<{ url: string }> {
  if (!i.quoteIds.length) throw new Refused("Your bag is empty.");
  if (!payments()) throw new Refused(PAYMENTS_OFF, 503);
  // Theirs, before anything happens to it.
  const before = await getQuotes(viewer, [...new Set(i.quoteIds)]);
  await closeEarlierAttempts({ quoteIds: before.map((q) => q.id) });
  const listed = await listedOf(before.flatMap((q) => q.designId ?? []));
  const ships = before.some((q) => q.delivery === "ship");
  if (ships && !i.shipTo) throw new Refused("Please add a delivery address.");
  const point = i.shipTo ? await suburbPoint(i.shipTo) : null;

  const quotes: Quote[] = [];
  for (const q of before) {
    if (q.status === "ordered") throw new Refused(`${q.title} has already been ordered.`, 409);
    await mustBeListed(q, listed);
    if (q.expiresAt < new Date()) throw new Refused(`The price for ${q.title} has expired. Open it to get a new one.`, 409);
    if (q.basis === "manual") {
      await mustBeAble(q, q.printerId!);
      // The maker worked out the postage for one suburb, so the price is only good there.
      if (q.delivery === "ship" && (q.destPostcode !== i.shipTo!.postcode || q.destState !== i.shipTo!.state)) throw new Refused(`${q.title} was priced for posting to ${q.destSuburb} ${q.destState} ${q.destPostcode}. Use an address there, or change the suburb on its price page to ask for a new price.`, 409);
      quotes.push(q);
      continue;
    }
    // Keep the printer they chose. The full address may still change postage or dates.
    const to = q.delivery === "ship" && i.shipTo ? { destSuburb: i.shipTo.suburb, destState: i.shipTo.state as State, destPostcode: i.shipTo.postcode, ...(point && { destLat: point.lat, destLng: point.lng, destPrecision: "locality" as const }) } : {};
    await db.update(schema.quotes).set({ ...to, printerPinned: true, userId: q.userId ?? viewer.userId }).where(eq(schema.quotes.id, q.id));
    quotes.push(await refreshQuote(q.id, viewer.from));
  }
  const stuck = quotes.find((q) => q.status !== "priced");
  if (stuck) throw new Refused(`${stuck.title}: ${stuck.problem ?? "we are still working out the price."}`, 409);
  const parcels = await intoParcels(quotes);
  const total = add(parcels, (p) => add(p.prints, (x) => x.price.totalCents));
  const moved = await movedOn(before, quotes);
  if (moved.length || total !== i.agreedTotalCents) throw new PriceChanged(total, moved);

  const materials = new Map((await db.select().from(schema.materials)).map((m) => [m.id, m.name]));
  return openCheckout(viewer, i.contact, parcels.flatMap(({ prints, timing }) => {
    const parcelId = prints.length > 1 ? uuidv7() : null;
    return prints.map(({ quote: q, price }) => ({
      kind: "print" as const, title: q.title, quoteId: q.id, price, totalCents: price.totalCents, platformFeeCents: price.platformFeeCents, delivery: q.delivery, parcelId,
      shipTo: q.delivery === "ship" ? i.shipTo : null, destLat: q.destLat, destLng: q.destLng, dispatchBy: timing?.dispatchBy, arriveFrom: timing?.arriveFrom, arriveTo: timing?.arriveTo,
      line: {
        name: `${q.quantity > 1 ? `${q.quantity} × ` : ""}${q.title}`, amountCents: price.totalCents,
        detail: `${materials.get(q.materialId)}${q.colour ? `, ${q.colour}` : ""}. ${price.shippingLabel}${price.shippingCents ? " included" : ""}.${timing?.arriveTo && q.delivery === "ship" ? ` Expected by ${day(timing.arriveTo)}.` : ""}`,
      },
    }));
  }), quotes.length === 1 && !quotes[0].baggedAt ? `/quote/${quotes[0].id}` : "/bag", quotes, (tx) => mustBeStill(tx, quotes));
}

export type { Draft, Order };
export const ordersInCheckout = (conn: Conn, checkoutId: string) => conn.select().from(O).where(eq(O.checkoutId, checkoutId));
