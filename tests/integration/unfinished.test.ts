import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { readableFile } from "@/server/files/access";
import type { Viewer } from "@/server/files/service";
import { fromPrices } from "@/server/catalogue/prices";
import { listDesigns } from "@/server/catalogue/service";
import { closeCheckout } from "@/server/orders/attempts";
import { checkoutQuotes } from "@/server/orders/checkout";
import { orderToken } from "@/server/orders/core";
import { pickUp, remindUnfinished, stopReminding, unfinished } from "@/server/orders/unfinished";
import { bagIds, setInBag } from "@/server/bag";
import { createQuote, getQuote, repeatQuote } from "@/server/quotes/service";
import { saveShippingRates } from "@/server/people/makers";
import { deliveryNote } from "@/ui/design-card";
import { binaryStl, boxTris } from "../shapes";
import { bought, contact, home, openShop, order, part, priced } from "./shop";
import { drain, maker, pay, place, POST, upload, user, visitor } from "./world";

const stripe = openShop();
const { checkouts: C, emails: E } = schema;

const reminders = () => db.select().from(E).where(eq(E.kind, "bag-reminder")).orderBy(E.createdAt);
/** Gets as far as the payment page, then closes it. `hours` ago. */
async function leaves(v: Viewer, quoteIds: string[], o: { remind?: boolean; hours?: number } = {}) {
  const quotes = await Promise.all(quoteIds.map((id) => getQuote(v, id)));
  const post = Math.max(...quotes.map((q) => q.price!.shippingCents));
  await checkoutQuotes(v, { quoteIds, contact: { ...contact, remind: o.remind }, shipTo: home, agreedTotalCents: quotes.reduce((n, q) => n + q.price!.itemsCents, 0) + post });
  const [c] = await db.select().from(C).orderBy(sql`${C.createdAt} desc`).limit(1);
  await closeCheckout(c.id, "The payment page expired.");
  await db.update(C).set({ createdAt: sql`now() - ${`${o.hours ?? 5} hours`}::interval` }).where(eq(C.id, c.id));
  return c.id;
}
/** The id and key in the link of the newest reminder. */
const link = async () => /\/unfinished\/([\w-]+)\/([\w-]+)/.exec((await reminders()).at(-1)!.textBody)!.slice(1) as [string, string];

describe("orders people start and do not finish", () => {
  it("reminds only somebody who asked, once, and says who is writing and how to stop it", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v);
    await leaves(v, [q.id]);
    await remindUnfinished(new Date());
    expect(await reminders()).toHaveLength(0);

    const id = await leaves(v, [q.id], { remind: true, hours: 1 });
    await remindUnfinished(new Date());
    expect(await reminders()).toHaveLength(0); // they may still be looking for their card
    await db.update(C).set({ createdAt: sql`now() - interval '4 hours'` }).where(eq(C.id, id));
    await remindUnfinished(new Date());
    await remindUnfinished(new Date());
    const [mail, ...more] = await reminders();
    expect(more).toHaveLength(0);
    expect(mail).toMatchObject({ toEmail: contact.email, subject: "Still want bracket?" });
    expect(mail.textBody).toMatch(/You asked for this/);
    expect(mail.textBody).toMatch(/Stop reminders: http\S+\?stop/);
    expect(mail.textBody).toMatch(/Sent by /);

    const [a, key] = await link();
    expect(await unfinished(a, key)).toMatchObject({ paid: false, reminders: true, prints: [{ title: "bracket", quantity: 1 }] });
    await expect(unfinished(a, `${key.slice(0, -1)}${key.endsWith("a") ? "b" : "a"}`)).rejects.toThrow(/could not find/);
  });

  it("goes by what they did last", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v);
    await leaves(v, [q.id], { remind: true, hours: 8 });
    // They came back, left the box empty this time, and left again.
    await leaves(v, [q.id], { hours: 4 });
    await remindUnfinished(new Date());
    expect(await reminders()).toHaveLength(0);

    // Somebody who came back and paid does not need one either.
    const w = visitor(), r = await priced(w), other = { ...contact, email: "kim@example.test" };
    const first = await leaves(w, [r.id], { remind: true, hours: 6 });
    await db.update(C).set({ email: other.email }).where(eq(C.id, first));
    await checkoutQuotes(w, { quoteIds: [r.id], contact: other, shipTo: home, agreedTotalCents: r.price!.totalCents });
    const [last] = await db.select().from(C).orderBy(sql`${C.createdAt} desc`).limit(1);
    await pay(stripe, last.id);
    await remindUnfinished(new Date());
    expect(await reminders()).toHaveLength(0);
  });

  it("stops every reminder to that address, until they tick the box again", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v);
    await leaves(v, [q.id], { remind: true, hours: 20 });
    await remindUnfinished(new Date());
    const [id, key] = await link();
    const second = await leaves(v, [q.id], { remind: true, hours: 4 });
    await stopReminding(id, key);
    await remindUnfinished(new Date());
    expect(await reminders()).toHaveLength(1);
    expect((await db.select({ remind: C.remind }).from(C).where(eq(C.id, second)))[0].remind).toBe(false);
    await leaves(v, [q.id], { remind: true, hours: 3.5 });
    await remindUnfinished(new Date());
    expect(await reminders()).toHaveLength(2);
  });

  it("puts one print back on its price, and several in the bag, on another device", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v, { quantity: 2, strength: "strong" });
    await leaves(v, [q.id], { remind: true });
    await remindUnfinished(new Date());
    const [id, key] = await link();
    // The same browser goes back to the very same price.
    expect(await pickUp(v, id, key, null)).toBe(`/quote/${q.id}`);
    // Their phone gets a copy with the same settings, going to the same suburb, and can open the model.
    const phone = visitor(), to = await pickUp(phone, id, key, null), copy = await getQuote(phone, to.slice("/quote/".length));
    expect(copy.id).not.toBe(q.id);
    expect(copy).toMatchObject({ status: "priced", quantity: 2, strength: "strong", destSuburb: q.destSuburb, modelFileId: q.modelFileId });
    expect(copy.price!.totalCents).toBe(q.price!.totalCents);
    expect(await readableFile(phone, q.modelFileId)).not.toBeNull();
    expect(await readableFile(visitor(), q.modelFileId)).toBeNull();

    const w = visitor(), a = await priced(w), f = await upload(w, binaryStl(boxTris(20.2, 30.3, 10.1)), "cover.stl");
    const b = await createQuote(w, { fileId: f.id }, await place("brunswick vic"));
    await drain();
    await setInBag(w, a.id, true); await setInBag(w, b, true);
    await leaves(w, [a.id, b], { remind: true, hours: 4 });
    await remindUnfinished(new Date());
    const tablet = visitor(), [id2, key2] = await link();
    expect(await pickUp(tablet, id2, key2, null)).toBe("/bag");
    expect(await bagIds(tablet)).toHaveLength(2);
  });

  it("does not offer to order something twice", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v);
    await leaves(v, [q.id], { remind: true });
    await remindUnfinished(new Date());
    const [id, key] = await link();
    await db.update(schema.quotes).set({ status: "ordered" }).where(eq(schema.quotes.id, q.id));
    expect((await unfinished(id, key)).prints).toHaveLength(0);
    await expect(pickUp(visitor(), id, key, null)).rejects.toThrow(/has been ordered since/);
  });
});

describe("the emailed link to an order", () => {
  it("opens the part and lets them order it again on another device", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { q, o } = await bought(stripe);
    const phone = { ...visitor(), orderKeys: { [o.code]: orderToken(o.id) } };
    expect(await readableFile(phone, q.modelFileId)).not.toBeNull();
    expect(await readableFile({ ...visitor(), orderKeys: { [o.code]: "x".repeat(32) } }, q.modelFileId)).toBeNull();
    const again = await getQuote(phone, await repeatQuote(phone, await getQuote({ ...phone, staff: true } as never, q.id), null));
    expect(again).toMatchObject({ title: q.title, modelFileId: q.modelFileId, status: "priced" });
    // An account the order moved into can open it from anywhere too.
    const u = await user("Sam Nguyen");
    await db.update(schema.orders).set({ userId: u.id }).where(eq(schema.orders.id, o.id));
    expect(await readableFile({ userId: u.id, visitorId: visitor().visitorId }, q.modelFileId)).not.toBeNull();
  });
});

describe("prices in a list of designs", () => {
  it("come with the same maker's cheapest postage that fits the part", async () => {
    // Cheap to print and dear to post, against the other way round. "From" has to be one real offer, not the best of both.
    const cheap = await maker("Coburg Prints", "coburg vic", { hourly: 100 });
    await saveShippingRates(cheap.user.id, [{ ...POST, priceCents: 1450 }, { ...POST, label: "Letter", priceCents: 300, maxGrams: 50 }, { ...POST, label: "In Victoria", priceCents: 1100, sameStateOnly: true }]);
    await maker("Preston Prints", "preston vic", { hourly: 900 });
    const u = await user("Noor"), f = await upload({ userId: u.id, visitorId: visitor().visitorId }, part, "clip.stl");
    await db.insert(schema.designs).values({ slug: "clip", title: "Clip", summary: "Holds things.", creatorName: "Noor", creatorId: u.id, sourceId: "creators", sourceRef: "clip", licenceId: "authorised", categoryId: "home", modelFileId: f.id, status: "published", publishedAt: new Date(), defaultMaterialId: "pla" });
    const { items: [d] } = await listDesigns({ limit: 1 });
    const v = visitor(), id = await createQuote(v, { designId: d.id }, await place("brunswick vic"));
    await drain();
    const q = await getQuote(v, id), from = (await fromPrices([d.id]))[d.id];
    expect(q.printerId).toBe(cheap.printerId);
    expect(from).toMatchObject({ makers: 2, cents: q.price!.itemsCents, postCents: 1100, collect: false });
    expect(deliveryNote([from])).toBe("Delivery starts at $11.00.");
    expect(deliveryNote([{ postCents: null, collect: true }, { postCents: 890, collect: false }])).toBe("Delivery starts at $8.90, or collect it for free.");
    // Buying a print of somebody else's design does not hand over their file.
    await checkoutQuotes(v, { quoteIds: [id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    await pay(stripe, (await order()).checkoutId);
    expect(await readableFile(v, f.id)).toBeNull();
  });
});
