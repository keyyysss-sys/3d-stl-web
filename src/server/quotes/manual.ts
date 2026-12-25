import { and, eq, isNull, sql } from "drizzle-orm";
import { money } from "../../lib/format";
import { db, schema } from "../db";
import { arrivalWindow, dispatchDay } from "../delivery/calendar";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import type { Viewer } from "../files/service";
import { anySize, findPrinters } from "../matching/query";
import { site, userEmail } from "../orders/core";
import { priceManual } from "./pricing";
import { destOf, getQuote, mustBeListed } from "./service";

const { quotes: Q, manualQuotes: MQ } = schema;
const ASK = 3;

/** When the slicer cannot price a part, up to three nearby makers with the material are asked to. */
export async function requestManualQuote(viewer: Viewer, quoteId: string, i: { email: string; note: string }): Promise<number> {
  const q = await getQuote(viewer, quoteId);
  if (!["needs_manual", "manual_requested"].includes(q.status)) throw new Refused("This part already has a price.", 409);
  await mustBeListed(q);
  if (q.delivery === "ship" && !destOf(q)) throw new Refused("Tell us the suburb it is going to first, so makers can work out the postage.");
  const printers = await findPrinters({ need: anySize(q.materialId), method: q.delivery, from: destOf(q), excludeUserId: q.userId, limit: 30 });
  const makers = [...new Map(printers.map((p) => [p.makerId, p])).values()].slice(0, ASK);
  const dest = destOf(q);
  if (!makers.length) {
    await db.insert(schema.waitlist).values({ email: i.email, quoteId: q.id, materialId: q.materialId, suburb: dest?.suburb, state: dest?.state, lat: dest?.lat, lng: dest?.lng });
    return 0;
  }
  await db.transaction(async (tx) => {
    await tx.update(Q).set({ status: "manual_requested" }).where(eq(Q.id, q.id));
    for (const m of makers) {
      const [row] = await tx.insert(MQ).values({ quoteId: q.id, printerId: m.printerId, note: i.note.slice(0, 1000) }).onConflictDoNothing().returning();
      if (!row) continue;
      const who = await userEmail(tx, m.makerUserId);
      await notify(tx, m.makerUserId, { title: `Can you price ${q.title}?`, href: "/maker/quotes" });
      await sendEmail(tx, { kind: "manual-quote-asked", to: who.email, dedupeKey: `manual-quote-asked:${row.id}`, subject: `Can you price ${q.title}?`, body: ["A customer has a part our slicer could not price by itself.", ...(q.problem ? [q.problem] : []), ...(i.note ? [`They said: “${i.note}”`] : [])], action: { label: "Look at the part", url: site("/maker/quotes") } });
    }
    // Remember where to send the answer, for people without an account.
    await tx.insert(schema.waitlist).values({ email: i.email, quoteId: q.id, materialId: q.materialId, notifiedAt: new Date() });
  });
  return makers.length;
}

async function mine(userId: string, id: string) {
  const [row] = await db.select({ mq: MQ, q: Q, maker: schema.makers, printer: schema.printers }).from(MQ).innerJoin(Q, eq(Q.id, MQ.quoteId)).innerJoin(schema.printers, eq(schema.printers.id, MQ.printerId)).innerJoin(schema.makers, eq(schema.makers.id, schema.printers.makerId)).where(and(eq(MQ.id, id), eq(schema.makers.userId, userId)));
  if (!row) throw new Refused("We could not find that request.", 404);
  return row;
}

export async function answerManualQuote(userId: string, id: string, i: { itemsCents: number; shippingCents: number; productionDays: number; note: string } | null): Promise<void> {
  const { mq, q, maker } = await mine(userId, id);
  if (mq.answeredAt || mq.declinedAt || q.status !== "manual_requested") throw new Refused("This request has already been answered or withdrawn.", 409);
  await mustBeListed(q);
  await db.transaction(async (tx) => {
    if (!i) {
      await tx.update(MQ).set({ declinedAt: new Date() }).where(eq(MQ.id, id));
      return;
    }
    await tx.update(MQ).set({ ...i, shippingCents: q.delivery === "collect" ? 0 : i.shippingCents, answeredAt: new Date() }).where(eq(MQ.id, id));
    const [to] = await tx.select({ email: schema.waitlist.email }).from(schema.waitlist).where(eq(schema.waitlist.quoteId, q.id)).orderBy(sql`${schema.waitlist.createdAt} desc`).limit(1);
    await notify(tx, q.userId, { title: `${maker.displayName} can print ${q.title}`, body: `${money(i.itemsCents + i.shippingCents)} including delivery.`, href: `/quote/${q.id}` });
    if (to) await sendEmail(tx, { kind: "manual-quote-answered", to: to.email, dedupeKey: `manual-quote-answered:${id}`, subject: `${maker.displayName} can print ${q.title}`, body: [[["Print", money(i.itemsCents)], ["Delivery", i.shippingCents ? money(i.shippingCents) : "Collect"], ["Ready in", `${i.productionDays} working days`]], ...(i.note ? [i.note] : [])], action: { label: "See the price", url: site(`/quote/${q.id}`) } });
  });
}

/** The customer picks one maker's price. From here it behaves like any other priced quote. */
export async function chooseManualQuote(viewer: Viewer, quoteId: string, manualId: string): Promise<void> {
  const q = await getQuote(viewer, quoteId);
  const [row] = await db.select({ mq: MQ, maker: schema.makers }).from(MQ).innerJoin(schema.printers, eq(schema.printers.id, MQ.printerId)).innerJoin(schema.makers, eq(schema.makers.id, schema.printers.makerId)).where(and(eq(MQ.id, manualId), eq(MQ.quoteId, q.id), isNull(MQ.declinedAt)));
  if (!row?.mq.answeredAt || q.status === "ordered") throw new Refused("That price is no longer available.", 409);
  await mustBeListed(q);
  const { mq, maker } = row;
  const plan = dispatchDay(new Date(), { state: maker.state, workdays: maker.workdays, cutoffHour: maker.cutoffHour, handlingDays: maker.handlingDays, dailyPrintHours: maker.dailyPrintHours }, { productionDays: mq.productionDays! });
  const [rate] = await db.select().from(schema.makerShippingRates).where(and(eq(schema.makerShippingRates.makerId, maker.id), eq(schema.makerShippingRates.active, true))).orderBy(sql`${schema.makerShippingRates.transitDaysMax} desc`).limit(1);
  const arrive = q.delivery === "ship" && rate && q.destState ? arrivalWindow(plan.day, { min: rate.transitDaysMin, max: rate.transitDaysMax }, q.destState) : null;
  const [shelf] = await db.select({ colours: schema.printerMaterials.colours }).from(schema.printerMaterials).where(and(eq(schema.printerMaterials.printerId, mq.printerId), eq(schema.printerMaterials.materialId, q.materialId)));
  await db.update(Q).set({
    status: "priced", basis: "manual", printerId: mq.printerId, printerPinned: true, problem: null, colour: (shelf?.colours.find((c) => c.name === q.colour) ?? shelf?.colours[0])?.name ?? q.colour,
    price: priceManual({ itemsCents: mq.itemsCents!, feeBps: env().PLATFORM_FEE_BPS, gstRegistered: maker.gstRegistered, shipping: { priceCents: mq.shippingCents!, label: q.delivery === "collect" ? `Collect in ${maker.suburb}` : "Postage quoted by the maker", source: q.delivery === "collect" ? "collect" : "manual" } }),
    timing: { dispatchBy: plan.day, arriveFrom: arrive?.from ?? (q.delivery === "collect" ? plan.day : null), arriveTo: arrive?.to ?? (q.delivery === "collect" ? plan.day : null), transitSource: q.delivery === "collect" ? "collect" : arrive ? "maker" : null, productionDays: mq.productionDays!, queueHours: 0 },
  }).where(eq(Q.id, q.id));
}
