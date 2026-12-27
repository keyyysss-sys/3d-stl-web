import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { pastOrders, printsUnderWay, unusedPrices } from "@/server/account";
import { findDesigns } from "@/server/admin/desk";
import * as admin from "@/server/admin/service";
import { setInBag } from "@/server/bag";
import { submitDesign, withdrawDesign } from "@/server/catalogue/service";
import { db, schema } from "@/server/db";
import { readableFile } from "@/server/files/access";
import type { Viewer } from "@/server/files/service";
import { checkoutQuotes } from "@/server/orders/checkout";
import { acceptOrder } from "@/server/orders/maker";
import { handQuotes, makerJob, makerJobs, makerWaiting, type MakerJobView } from "@/server/orders/maker-view";
import { orderView } from "@/server/orders/view";
import { addPortfolioItem, removePortfolioItem } from "@/server/people/designers";
import { answerManualQuote, chooseManualQuote, requestManualQuote } from "@/server/quotes/manual";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { contact, home, openShop, order, part } from "./shop";
import { designer, drain, maker, pay, place, upload, user, visitor } from "./world";

const stripe = openShop();
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
const STRANGER: Viewer = { userId: null, visitorId: null };
const opens = (ids: string[], who: Viewer = STRANGER) => Promise.all(ids.map(async (id) => !!(await readableFile(who, id))));
const OPEN = [true, true, true], SHUT = [false, false, false];

const setUp = async (licenceId = "cc-by") => {
  const m = await maker("Coburg Prints", "coburg vic"), ana = await user("Ana"), ada = { id: (await user("Ada", "admin")).id, role: "admin" as const };
  const v = { ...visitor(), userId: ana.id }, model = await upload(v, part, "clip.stl"), image = await upload(v, PNG, "clip.png", "photo");
  const id = await submitDesign(ana, v, { title: "Cable clip", summary: "Holds one cable.", description: "", categoryId: "desk", licenceId, sourceUrl: null, creatorName: "Ana", confirmsRights: true, modelFileId: model.id, imageFileId: image.id });
  await drain();
  const [an] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, model.id));
  return { m, ana, v, id, files: [model.id, an.meshFileId!, image.id], list: () => admin.reviewDesign(ada, id, { approve: true, note: "" }), takeDown: () => admin.reviewDesign(ada, id, { approve: false, note: "The person who drew it says it is theirs." }) };
};
/** Somebody opens the design and gets a price for it. */
const wanted = async (designId: string) => {
  const v = visitor(), id = await createQuote(v, { designId }, await place("brunswick vic"));
  await drain();
  return { v, q: await getQuote(v, id) };
};

/** People who find their work here are told we take it down. This is what that has to mean. */
describe("a design that is taken down", () => {
  it("opens its files to everybody only while it is listed", async () => {
    const { ana, v, id, files, list, takeDown } = await setUp();
    // Nobody has checked it yet, so only the person who sent it can see it.
    expect([await opens(files), await opens(files, v)]).toEqual([SHUT, OPEN]);
    await list();
    expect(await opens(files)).toEqual(OPEN);
    await takeDown();
    expect([await opens(files), await opens(files, v)]).toEqual([SHUT, OPEN]);
    await list();
    expect(await opens(files)).toEqual(OPEN);
    await withdrawDesign(ana.id, id);
    expect(await opens(files)).toEqual(SHUT);
  });

  it("cannot be bought any more, not even at a price somebody already has", async () => {
    const { id, list, takeDown } = await setUp();
    await list();
    const { v, q } = await wanted(id), buy = () => checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    expect(await quoteView(v, q.id)).toMatchObject({ over: null, origin: { slug: "cable-clip" } });
    await takeDown();
    expect(await quoteView(v, q.id)).toMatchObject({ over: "gone", part: { meshId: null }, origin: { slug: null, imageFileId: null }, others: [], printer: null });
    const no = "Cable clip is no longer listed, so it cannot be ordered.";
    await expect(buy()).rejects.toThrow(no);
    await expect(updateQuote(v, q.id, { quantity: 2 })).rejects.toThrow(no);
    await expect(setInBag(v, q.id, true)).rejects.toThrow(no);
    // Taking it out of the bag still works.
    await setInBag(v, q.id, false);
    expect(await db.select().from(schema.orders)).toEqual([]);
    // Listed again after a mistake, and the price still stands.
    await list();
    expect(await quoteView(v, q.id)).toMatchObject({ over: null });
    expect((await buy()).url).toBeTruthy();
  });

  it("leaves orders that were already paid for as they are, without its picture", async () => {
    const { m, id, files, list, takeDown } = await setUp(), sam = await user("Sam"), [, mesh, image] = files;
    await list();
    const { v, q } = await wanted(id), mine = { ...v, userId: sam.id };
    await checkoutQuotes(mine, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const o = await order();
    await pay(stripe, o.checkoutId);
    await drain();
    await acceptOrder(m.user.id, o.id);
    const [row] = await db.select().from(schema.makers).where(eq(schema.makers.id, m.id));
    const pictures = async () => [(await orderView(mine, o.code)).part!.image, (await printsUnderWay({ userId: sam.id, visitorId: null }))[0].look.src, (await makerJobs(row)).toMake[0].look.src].map((x) => x?.includes(image) ?? false);
    expect(await pictures()).toEqual([true, true, true]);
    await takeDown();
    expect(await pictures()).toEqual([false, false, false]);
    // The maker can still finish the job.
    expect(((await makerJob(m.user.id, o.code)) as MakerJobView).part.meshId).toBe(mesh);
    expect(await opens(files, { userId: m.user.id, visitorId: null })).toEqual([true, true, false]);
    // And the customer's page does not ask for a file they cannot open.
    const page = await orderView(mine, o.code);
    expect([page.part!.meshId, page.part!.slug, page.can.again]).toEqual([null, null, false]);
    // Whoever took it down is told that somebody is still waiting for one.
    const [row2] = (await findDesigns({ view: "hidden", q: null, source: null, page: 1 })).rows;
    expect([row2.title, row2.unposted]).toEqual(["Cable clip", 1]);
    await db.update(schema.orders).set({ status: "completed" });
    expect((await findDesigns({ view: "hidden", q: null, source: null, page: 1 })).rows[0].unposted).toBe(0);
    expect((await pastOrders({ userId: sam.id, visitorId: null }, 5)).orders.map((x) => x.canRepeat)).toEqual([false]);
    await list();
    expect((await pastOrders({ userId: sam.id, visitorId: null }, 5)).orders.map((x) => x.canRepeat)).toEqual([true]);
  });

  it("is not priced by hand any more", async () => {
    const { m, id, list, takeDown } = await setUp();
    await list();
    const { v, q } = await wanted(id), [row] = await db.select().from(schema.makers).where(eq(schema.makers.id, m.id)), no = /no longer listed/;
    // As if the slicer had given up on it.
    await db.update(schema.slices).set({ status: "failed" });
    await db.update(schema.quotes).set({ status: "needs_manual", price: null, basis: null }).where(eq(schema.quotes.id, q.id));
    await requestManualQuote(v, q.id, { email: contact.email, note: "" });
    const [asked] = (await handQuotes(row)).open;
    expect([asked.title, (await makerWaiting(row)).quotes]).toEqual(["Cable clip", 1]);
    await takeDown();
    expect([(await handQuotes(row)).open, (await makerWaiting(row)).quotes]).toEqual([[], 0]);
    const answer = () => answerManualQuote(m.user.id, asked.id, { itemsCents: 1500, shippingCents: 900, productionDays: 2, note: "" });
    await expect(answer()).rejects.toThrow(no);
    await expect(requestManualQuote(v, q.id, { email: contact.email, note: "" })).rejects.toThrow(no);
    await list();
    await answer();
    await takeDown();
    await expect(chooseManualQuote(v, q.id, asked.id)).rejects.toThrow(no);
  });

  it("is not offered to somebody who left before paying", async () => {
    const { id, list, takeDown } = await setUp(), sam = await user("Sam");
    await list();
    const { q } = await wanted(id);
    await db.update(schema.quotes).set({ userId: sam.id }).where(eq(schema.quotes.id, q.id));
    expect(await unusedPrices({ userId: sam.id, visitorId: null })).toHaveLength(1);
    await takeDown();
    expect(await unusedPrices({ userId: sam.id, visitorId: null })).toEqual([]);
  });
});

describe("a design whose creator does not share the file", () => {
  it("shows customers its picture, and never its 3D file", async () => {
    const { id, files, list } = await setUp("authorised");
    await list();
    expect(await opens(files)).toEqual([false, false, true]);
    const { v, q } = await wanted(id);
    expect(await quoteView(v, q.id)).toMatchObject({ status: "priced", over: null, part: { meshId: null }, origin: { imageFileId: files[2] } });
  });
});

describe("a designer's pictures", () => {
  it("are open to everybody from the day they are listed until the picture or the designer goes", async () => {
    const d = await designer("Priya Designs"), v = { userId: d.user.id, visitorId: visitor().visitorId }, set = (status: "draft" | "active" | "suspended") => db.update(schema.designers).set({ status });
    const [one, two] = [await upload(v, PNG, "one.png", "portfolio"), await upload(v, PNG, "two.png", "portfolio")];
    await set("draft");
    for (const f of [one, two]) await addPortfolioItem(d.user.id, { title: "A wheel", description: "", imageFileId: f.id, externalUrl: null });
    expect([await opens([one.id, two.id]), await opens([one.id, two.id], v)]).toEqual([[false, false], [true, true]]);
    await set("active");
    expect(await opens([one.id, two.id])).toEqual([true, true]);
    const [item] = await db.select().from(schema.portfolioItems).where(eq(schema.portfolioItems.imageFileId, one.id));
    await removePortfolioItem(d.user.id, item.id);
    expect(await opens([one.id, two.id])).toEqual([false, true]);
    await set("suspended");
    expect(await opens([one.id, two.id])).toEqual([false, false]);
  });
});
