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
import { payments, type Line } from "../payments/driver";
import { intoParcels } from "../quotes/parcels";
import { mustBeAble } from "../quotes/manual";
import { getQuotes, mustBeListed, refreshQuote, type Quote } from "../quotes/service";
import { day } from "../../lib/format";
import { closeCheckout, closeEarlierAttempts } from "./attempts";
import { hashToken, O, orderToken, site, type Order } from "./core";
import { add } from "./parcel";

export type Contact = { name: string; email: string; /** They asked for one email if they do not finish. */ remind?: boolean };

/** The total moved between the page the customer saw and the moment they pressed pay. */
export class PriceChanged extends Refused {
  constructor(public totalCents: number) {
    super("The total has changed since you opened this page. Please check it and confirm again.", 409);
  }
}

export const PAYMENTS_OFF = "Card payments are not connected on this site yet, so nothing can be ordered or charged.";

type Draft = Pick<typeof O.$inferInsert, "kind" | "title" | "price" | "totalCents" | "platformFeeCents" | "quoteId" | "projectId" | "designerId" | "delivery" | "parcelId" | "shipTo" | "destLat" | "destLng" | "dispatchBy" | "arriveFrom" | "arriveTo"> & { line: Line };

/**
 * Somebody can have the same print open twice: a second press of the button, or its price page in another tab. What they pay for has to be
 * what the price was for, so these must still be as they were read, and not on their way to being paid already.
 */
async function mustBeStill(tx: Conn, quotes: Quote[]): Promise<void> {
  const Q = schema.quotes, ids = quotes.map((q) => q.id);
  const now = new Map((await tx.select({ id: Q.id, updatedAt: Q.updatedAt }).from(Q).where(inArray(Q.id, ids)).orderBy(Q.id).for("update")).map((q) => [q.id, q.updatedAt.getTime()]));
  if (quotes.some((q) => now.get(q.id) !== q.updatedAt.getTime()) || (await tx.$count(O, and(inArray(O.quoteId, ids), ne(O.status, "cancelled"))))) throw new Refused("This changed while we were opening the payment page. You have not been charged. Please check it and try again.", 409);
}

/** Saves the unpaid order, then opens a payment page for exactly that amount. */
export async function openCheckout(viewer: Viewer, contact: Contact, drafts: Draft[], back: string, quotes: Quote[] = []): Promise<{ url: string }> {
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
    if (quotes.length) await mustBeStill(tx, quotes);
    await tx.insert(schema.checkouts).values({ id: checkoutId, visitorId: viewer.visitorId!, userId: viewer.userId, email: contact.email, name: contact.name, remind: contact.remind, totalCents, expiresAt });
    await tx.insert(O).values(drafts.map(({ line: _line, ...d }, n) => ({ ...d, id: ids[n], code: humanCode(d.kind === "print" ? "P" : "D"), checkoutId, visitorId: viewer.visitorId!, userId: viewer.userId, email: contact.email, customerName: contact.name, accessTokenHash: hashToken(orderToken(ids[n])) })));
    await tx.insert(schema.payments).values({ id: paymentId, checkoutId, provider: driver.name, amountCents: totalCents });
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

/** Turns the bag into one payment. Prices are worked out again on the server first. */
export async function checkoutQuotes(viewer: Viewer, i: { quoteIds: string[]; contact: Contact; shipTo: ShipTo | null; agreedTotalCents: number }): Promise<{ url: string }> {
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
    quotes.push(await refreshQuote(q.id));
  }
  const stuck = quotes.find((q) => q.status !== "priced");
  if (stuck) throw new Refused(`${stuck.title}: ${stuck.problem ?? "we are still working out the price."}`, 409);
  const parcels = await intoParcels(quotes);
  const total = add(parcels, (p) => add(p.prints, (x) => x.price.totalCents));
  if (total !== i.agreedTotalCents) throw new PriceChanged(total);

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
  }), quotes.length === 1 && !quotes[0].baggedAt ? `/quote/${quotes[0].id}` : "/bag", quotes);
}

export type { Draft, Order };
export const ordersInCheckout = (conn: Conn, checkoutId: string) => conn.select().from(O).where(eq(O.checkoutId, checkoutId));
