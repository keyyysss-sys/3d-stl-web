import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { hats } from "@/server/account";
import { closeDb, db, schema } from "@/server/db";
import { readableFile } from "@/server/files/access";
import type { Viewer } from "@/server/files/service";
import { inbox, readThread, sendMessage, threadFor } from "@/server/messages/service";
import { checkoutQuotes } from "@/server/orders/checkout";
import { orderToken } from "@/server/orders/core";
import { reportProblem } from "@/server/orders/customer";
import { acceptOrder, giveUpOrder } from "@/server/orders/maker";
import { orderView } from "@/server/orders/view";
import { answerManualQuote, chooseManualQuote, requestManualQuote } from "@/server/quotes/manual";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { acceptProposal, approveDesign, askForChanges, copyRequest, createRequest, declineInvite, deliverDesign, getRequestForDesigner, giveUpProject, submitProposal, type NewRequest } from "@/server/requests/service";
import { designerBrief, designerProject } from "@/server/requests/designer-view";
import { leaveReview } from "@/server/reviews/service";
import { binaryStl, boxTris, stepBox } from "../shapes";
import { FakeStripe } from "./fake-stripe";
import { bought, monthLater } from "./shop";
import { designer, drain, maker, pay, place, upload, user, visitor, wipe } from "./world";

const stripe = new FakeStripe();
beforeAll(() => stripe.start());
afterAll(async () => {
  await stripe.stop();
  await closeDb();
});
beforeEach(async () => {
  await wipe();
  stripe.reset();
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
const brief = (o: Partial<NewRequest> = {}): NewRequest => ({
  kind: "repair", specialisationId: "replacement", title: "Washing machine gear", description: "The plastic drive gear has lost three teeth.", name: "Sam Nguyen", email: "sam@example.test",
  whatBroke: "Three teeth sheared off", productModel: "Old top loader", measurements: "48 mm across, 12 mm thick", budgetCents: 15000, urgency: "week", fileIds: [], designerIds: [], ...o,
});
const orders = () => db.select().from(schema.orders).orderBy(schema.orders.createdAt);

describe("getting something designed", () => {
  it("runs from photos to an approved file, a paid designer and a printed part", async () => {
    const d = await designer("Priya Designs");
    const other = await designer("Someone Else");
    const m = await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const photo = await upload(v, PNG, "broken gear.png", "photo");
    const r = await createRequest(v, brief({ fileIds: [photo.id], designerIds: [d.id] }));

    // Only the invited designer can read the brief and its photos.
    await expect(getRequestForDesigner(other.user.id, r.code)).rejects.toThrow(/could not find/);
    const as = (userId: string): Viewer => ({ userId, visitorId: null });
    expect(await readableFile(as(d.user.id), photo.id)).not.toBeNull();
    expect(await readableFile(as(other.user.id), photo.id)).toBeNull();

    await submitProposal(d.user.id, r.code, { priceCents: 12000, deliveryDays: 4, scope: "Measure from photos, model the gear, supply STEP and STL.", revisions: 1 });
    await expect(submitProposal(other.user.id, r.code, { priceCents: 100, deliveryDays: 1, scope: "x", revisions: 0 })).rejects.toThrow(/could not find/);
    const [p] = await db.select().from(schema.proposals);

    // Hiring starts nothing until the money has arrived.
    await acceptProposal(v, r.code, p.id);
    const [o] = await orders();
    expect(o).toMatchObject({ kind: "design", status: "awaiting_payment", totalCents: 12000, platformFeeCents: 1200 });
    expect((await db.select().from(schema.projects))[0].stage).toBe("awaiting_payment");
    await pay(stripe, o.checkoutId);
    await drain();
    expect((await db.select().from(schema.projects))[0]).toMatchObject({ stage: "in_progress" });

    // First version, one round of changes, second version, approval.
    const box = Buffer.from(await stepBox(48, 48, 12));
    const v1 = await upload(as(d.user.id), box, "gear v1.step", "delivery");
    await deliverDesign(d.user.id, o.code, { fileIds: [v1.id], note: "First version." });
    await askForChanges(v, o.code, "The bore needs to be 8 mm, not 6 mm.");
    await expect(approveDesign(v, o.code, v1.id)).rejects.toThrow();
    const v2 = await upload(as(d.user.id), binaryStl(boxTris(48, 48, 12)), "gear v2.stl", "delivery");
    await deliverDesign(d.user.id, o.code, { fileIds: [v2.id], note: "Bore is now 8 mm." });
    await expect(askForChanges(v, o.code, "Another change please, thank you.")).rejects.toThrow(/have been used/);
    await expect(approveDesign(visitor(), o.code, v2.id)).rejects.toThrow(/could not find/);
    const projectId = await approveDesign(v, o.code, v2.id);
    await drain();
    expect((await orders())[0].status).toBe("completed");
    expect((await db.select().from(schema.transfers))[0]).toMatchObject({ amountCents: 10800, commissionCents: 1200 });
    await leaveReview(v, o.code, { rating: 5, body: "Fits perfectly." });
    expect((await db.select().from(schema.designers).where(eq(schema.designers.id, d.id)))[0].ratingCount).toBe(1);

    // The approved file goes straight to printing, with nothing to download or upload again.
    const quoteId = await createQuote(v, { projectId }, await place("brunswick vic"));
    await drain();
    const q = await getQuote(v, quoteId);
    expect(q).toMatchObject({ status: "priced", printerId: m.printerId, modelFileId: v2.id });
    await checkoutQuotes(v, { quoteIds: [q.id], contact: { name: "Sam Nguyen", email: "sam@example.test" }, shipTo: { name: "Sam Nguyen", line1: "1 Test St", line2: null, suburb: "Brunswick", state: "VIC", postcode: "3056" }, agreedTotalCents: q.price!.totalCents });
    const print = (await orders())[1];
    await pay(stripe, print.checkoutId);
    await drain();
    await acceptOrder(m.user.id, print.id);
    // The maker can now open the file they have to print. The designer who was not hired cannot.
    expect(await readableFile(as(m.user.id), v2.id)).not.toBeNull();
    expect(await readableFile(as(other.user.id), v2.id)).toBeNull();
  });

  it("closes the photos to the designer too once the project is over, unless something is wrong with it", async () => {
    const d = await designer("Priya Designs"), v = visitor(), as = (userId: string): Viewer => ({ userId, visitorId: null });
    const photo = await upload(v, PNG, "broken gear.png", "photo"), r = await createRequest(v, brief({ fileIds: [photo.id], designerIds: [d.id] }));
    await submitProposal(d.user.id, r.code, { priceCents: 9000, deliveryDays: 4, scope: "Measure from photos and model the gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    const [o] = await orders();
    await pay(stripe, o.checkoutId);
    await drain();
    const opens = async () => [!!(await readableFile(as(d.user.id), photo.id)), (await designerProject(d.user.id, o.code)).filesOpen, (await designerBrief(d.user.id, r.code)).filesOpen];
    expect(await opens()).toEqual([true, true, true]);
    const f = await upload(as(d.user.id), binaryStl(boxTris(48, 48, 12)), "gear.stl", "delivery");
    await deliverDesign(d.user.id, o.code, { fileIds: [f.id], note: "" });
    expect(await opens()).toEqual([true, true, true]);
    await approveDesign(v, o.code, f.id);
    expect(await opens()).toEqual([false, false, false]);
    // Their own drawing stays theirs.
    expect(await readableFile(as(d.user.id), f.id)).not.toBeNull();
    await reportProblem(o.id, v, { problem: "The files do not open or print", detail: "The bore is closed off." });
    expect(await opens()).toEqual([true, true, true]);
  });

  it("shows designers a first name only, and closes the photos to the ones who were not hired", async () => {
    const [a, b] = [await designer("Priya Designs"), await designer("Someone Else")];
    const v = visitor(), as = (userId: string): Viewer => ({ userId, visitorId: null });
    const photo = await upload(v, PNG, "broken gear.png", "photo");
    const r = await createRequest(v, brief({ fileIds: [photo.id], designerIds: [a.id, b.id] }));
    const quote = { priceCents: 9000, deliveryDays: 4, scope: "Measure from photos and model the gear.", revisions: 1 };
    await submitProposal(a.user.id, r.code, quote);
    await submitProposal(b.user.id, r.code, quote);
    expect(await readableFile(as(b.user.id), photo.id)).not.toBeNull();

    const [first] = await db.select().from(schema.proposals).where(eq(schema.proposals.designerId, a.id));
    await acceptProposal(v, r.code, first.id);
    const [o] = await orders();
    await pay(stripe, o.checkoutId);
    await drain();
    expect(await readableFile(as(a.user.id), photo.id)).not.toBeNull();
    expect(await readableFile(as(b.user.id), photo.id)).toBeNull();
    expect((await designerBrief(b.user.id, r.code)).state).toBe("closed");

    // Neither page a designer opens carries the customer's email or surname.
    const seen = JSON.stringify([await designerBrief(a.user.id, r.code), await designerProject(a.user.id, o.code)]);
    expect(seen).toContain("Sam");
    expect(seen).not.toMatch(/sam@example|Nguyen/);
    await expect(designerProject(b.user.id, o.code)).rejects.toThrow(/could not find/);
  });

  it("holds a quote still while the customer is paying for it, and lets it change if they walk away", async () => {
    const d = await designer("Priya Designs");
    const v = visitor();
    const r = await createRequest(v, brief({ designerIds: [d.id] }));
    const quote = { priceCents: 9000, deliveryDays: 4, scope: "Measure from photos and model the gear.", revisions: 1 };
    await submitProposal(d.user.id, r.code, quote);
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    await expect(submitProposal(d.user.id, r.code, { ...quote, priceCents: 12000 })).rejects.toThrow(/paying for it now/);
    await expect(declineInvite(d.user.id, r.code)).rejects.toThrow(/paying for it now/);

    await db.update(schema.checkouts).set({ expiresAt: new Date(Date.now() - 1000) });
    await submitProposal(d.user.id, r.code, { ...quote, priceCents: 12000 });
    const live = (await designerBrief(d.user.id, r.code)).quote;
    expect(live?.priceCents).toBe(12000);
    // Passing on the brief takes the quote back with it.
    await declineInvite(d.user.id, r.code);
    expect((await db.select().from(schema.proposals)).map((p) => p.status)).toEqual(["withdrawn", "withdrawn"]);
  });

  it("refunds everything when a designer hands a project back, and keeps the brief to send again", async () => {
    const [d, next] = [await designer("Priya Designs"), await designer("Someone Else")];
    const v = visitor();
    const photo = await upload(v, PNG, "broken gear.png", "photo");
    const r = await createRequest(v, brief({ fileIds: [photo.id], designerIds: [d.id] }));
    await submitProposal(d.user.id, r.code, { priceCents: 9000, deliveryDays: 4, scope: "Measure from photos and model the gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    const [o] = await orders();
    await pay(stripe, o.checkoutId);
    await drain();
    await expect(copyRequest(v, r.code)).rejects.toThrow(/still in use/);
    await expect(giveUpProject(next.user.id, o.code, "Not mine to give up.")).rejects.toThrow(/could not find/);
    await giveUpProject(d.user.id, o.code, "I am in hospital for a few weeks.");
    await drain();
    expect((await orders())[0].status).toBe("refunded");
    expect((await db.select().from(schema.refunds))[0]).toMatchObject({ amountCents: 9000, status: "succeeded" });
    expect(await db.select().from(schema.transfers)).toHaveLength(0);

    const again = await copyRequest(v, r.code);
    expect(again).toMatchObject({ title: r.title, description: r.description, status: "open" });
    expect(again.code).not.toBe(r.code);
    expect((await db.select().from(schema.designRequestFiles).where(eq(schema.designRequestFiles.requestId, again.id))).map((f) => f.fileId)).toEqual([photo.id]);
  });

  it("will not print a design that has not been approved", async () => {
    const d = await designer("Priya Designs");
    const v = visitor();
    const r = await createRequest(v, brief({ designerIds: [d.id] }));
    await submitProposal(d.user.id, r.code, { priceCents: 5000, deliveryDays: 4, scope: "A gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    const [proj] = await db.select().from(schema.projects);
    await expect(createQuote(v, { projectId: proj.id }, null)).rejects.toThrow();
  });

  it("approves by itself when the customer goes quiet, picking the newest printable file", async () => {
    const d = await designer("Priya Designs");
    const v = visitor();
    const r = await createRequest(v, brief({ designerIds: [d.id] }));
    await submitProposal(d.user.id, r.code, { priceCents: 5000, deliveryDays: 4, scope: "A gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    const [o] = await orders();
    await pay(stripe, o.checkoutId);
    await drain();
    const f = await upload({ userId: d.user.id, visitorId: null }, binaryStl(boxTris(20, 20, 5)), "gear.stl", "delivery");
    await deliverDesign(d.user.id, o.code, { fileIds: [f.id], note: "" });
    await monthLater((await orders())[0].id);
    await drain({ hurry: ["order.auto-complete"] });
    expect((await db.select().from(schema.projects))[0]).toMatchObject({ stage: "approved", approvedFileId: f.id });
    expect((await orders())[0].status).toBe("completed");
  });

  it("counts the days from the day it is in Australia", async () => {
    const d = await designer("Priya Designs"), v = visitor(), r = await createRequest(v, brief({ designerIds: [d.id] }));
    await submitProposal(d.user.id, r.code, { priceCents: 5000, deliveryDays: 4, scope: "A gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    // The last time it was half past ten in the evening in London, so early the next morning in Melbourne.
    const paidAt = new Date();
    if (paidAt.getUTCHours() < 23) paidAt.setUTCDate(paidAt.getUTCDate() - 1);
    paidAt.setUTCHours(22, 30, 0, 0);
    vi.useFakeTimers({ toFake: ["Date"], now: paidAt });
    onTestFinished(() => void vi.useRealTimers());
    await pay(stripe, (await orders())[0].checkoutId);
    await drain();
    expect((await db.select().from(schema.projects))[0].dueOn).toBe(new Date(paidAt.getTime() + (1 + 4) * 86_400_000).toISOString().slice(0, 10));
  });

  it("refuses a hand-over with nothing in it that can be printed", async () => {
    const d = await designer("Priya Designs");
    const v = visitor();
    const r = await createRequest(v, brief({ designerIds: [d.id] }));
    await submitProposal(d.user.id, r.code, { priceCents: 5000, deliveryDays: 4, scope: "A gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    const [o] = await orders();
    await pay(stripe, o.checkoutId);
    await drain();
    const pic = await upload({ userId: d.user.id, visitorId: null }, PNG, "render.png", "photo");
    await expect(deliverDesign(d.user.id, o.code, { fileIds: [pic.id], note: "" })).rejects.toThrow(/at least one STL/);
  });
});

describe("messages", () => {
  it("lets only the two sides in, and emails the other one at most once per half hour", async () => {
    const d = await designer("Priya Designs");
    const v = visitor();
    const r = await createRequest(v, brief({ designerIds: [d.id] }));
    const t = (await threadFor({ requestId: r.id, designerId: d.id }))!;
    const pic = await upload(v, PNG, "side view.png", "attachment");
    await sendMessage(v, t.id, { body: "Here is another angle.", fileIds: [pic.id] });
    await sendMessage(v, t.id, { body: "And one more thing.", fileIds: [] });
    const theirs = await readThread({ userId: d.user.id, visitorId: null }, t.id);
    expect(theirs.side).toBe("provider");
    expect(theirs.messages.map((m) => [m.sender, m.mine, m.files.length])).toEqual([["customer", false, 1], ["customer", false, 0]]);
    expect(await readableFile({ userId: d.user.id, visitorId: null }, pic.id)).not.toBeNull();
    const nosy = await user("Nosy Parker");
    await expect(readThread({ userId: nosy.id, visitorId: null }, t.id)).rejects.toThrow(/could not find/);
    await expect(sendMessage({ userId: nosy.id, visitorId: null }, t.id, { body: "Hi", fileIds: [] })).rejects.toThrow(/could not find/);
    expect(await readableFile({ userId: nosy.id, visitorId: null }, pic.id)).toBeNull();
    // The emailed link opens it on another device. A guess does not.
    expect((await readThread({ ...visitor(), orderKeys: { [r.code]: orderToken(r.id) } }, t.id)).side).toBe("customer");
    await expect(readThread({ ...visitor(), orderKeys: { [r.code]: orderToken(t.id) } }, t.id)).rejects.toThrow();
    // Staff can look, not speak.
    const staff = { userId: nosy.id, visitorId: null, staff: true };
    expect((await readThread(staff, t.id)).side).toBe("staff");
    await expect(sendMessage(staff, t.id, { body: "Hello", fileIds: [] })).rejects.toThrow(/Staff can read/);
    expect((await db.select().from(schema.emails).where(eq(schema.emails.kind, "new-message")))).toHaveLength(1);
  });
});

describe("pressing send again because the answer never came", () => {
  it("sends a brief once, unless something in it was changed", async () => {
    const d = await designer("Priya Designs"), v = visitor(), photo = await upload(v, PNG, "gear.png", "photo"), first = brief({ designerIds: [d.id], fileIds: [photo.id] });
    const r = await createRequest(v, first);
    expect((await createRequest(v, first, true)).code).toBe(r.code);
    expect((await createRequest(v, { ...first, measurements: "50 mm across" }, true)).code).not.toBe(r.code);
    await createRequest(v, { ...first, measurements: "50 mm across", fileIds: [] }, true);
    expect(await db.select().from(schema.designRequests)).toHaveLength(3);
    // The same words from somebody else, or on purpose, are a brief of their own.
    await createRequest(visitor(), { ...first, fileIds: [] }, true);
    await createRequest(v, first);
    expect(await db.select().from(schema.designRequests)).toHaveLength(5);
  });
  it("opens one brief when both tries arrive together", async () => {
    const v = visitor(), first = brief();
    const both = await Promise.all([createRequest(v, first, true), createRequest(v, first, true)]);
    expect(both[0].id).toBe(both[1].id);
  });
  it("sends a message once, also when the other side has answered since", async () => {
    const d = await designer("Priya Designs"), v = visitor(), r = await createRequest(v, brief({ designerIds: [d.id] })), t = (await threadFor({ requestId: r.id, designerId: d.id }))!;
    const pic = await upload(v, PNG, "side view.png", "attachment"), said = { body: "Here is another angle.", fileIds: [pic.id] }, them = { userId: d.user.id, visitorId: null };
    await sendMessage(v, t.id, said);
    await sendMessage(them, t.id, { body: "Thank you.", fileIds: [] });
    await sendMessage(v, t.id, { ...said, again: true });
    const words = async () => (await readThread(v, t.id)).messages.map((m) => m.body);
    expect(await words()).toEqual(["Here is another angle.", "Thank you."]);
    // Changed since, said by the other side, or said twice on purpose.
    await sendMessage(v, t.id, { ...said, fileIds: [], again: true });
    await sendMessage(them, t.id, { body: said.body, fileIds: [], again: true });
    await sendMessage(them, t.id, { body: said.body, fileIds: [] });
    expect(await words()).toHaveLength(5);
  });
});

describe("a conversation about a job that went to somebody else", () => {
  const as = (userId: string): Viewer => ({ userId, visitorId: null });
  const say = (who: Viewer, thread: string, body = "Is anything else needed?") => sendMessage(who, thread, { body, fileIds: [] });

  it("ends for a designer once another one is hired, and stays readable for both", async () => {
    const [a, b] = [await designer("Priya Designs"), await designer("Someone Else")], sam = await user("Sam Nguyen"), v = { ...visitor(), userId: sam.id };
    const r = await createRequest(v, brief({ designerIds: [a.id, b.id] }));
    const [withA, withB] = await Promise.all([a, b].map(async (d) => (await threadFor({ requestId: r.id, designerId: d.id }))!.id));
    await say(as(b.user.id), withB, "How wide is the shaft?");
    await submitProposal(a.user.id, r.code, { priceCents: 9000, deliveryDays: 4, scope: "Measure from photos and model the gear.", revisions: 1 });
    await acceptProposal(v, r.code, (await db.select().from(schema.proposals))[0].id);
    // Picked, not paid. They can still change their mind, so everybody can still talk.
    await say(as(b.user.id), withB);
    await say(v, withB);
    await pay(stripe, (await orders())[0].checkoutId);
    await drain();
    await expect(say(as(b.user.id), withB)).rejects.toThrow(/^The customer hired another designer/);
    await expect(say(v, withB)).rejects.toThrow(/^You hired another designer/);
    await say(as(a.user.id), withA);
    await say(v, withA);
    for (const who of [v, as(b.user.id)]) expect(await readThread(who, withB)).toMatchObject({ messages: { length: 3 }, ended: expect.stringMatching(/hired another designer/) });
    expect((await readThread(v, withA)).ended).toBeNull();
  });

  it("ends for a maker who handed the job back, and the customer can still read it", async () => {
    const [a, b] = [await maker("Coburg Prints", "coburg vic"), await maker("Preston Prints", "preston vic")], sam = await user("Sam Nguyen"), v = { ...visitor(), userId: sam.id };
    const { o } = await bought(stripe, v), talk = async (m: typeof a) => (await threadFor({ orderId: o.id, makerId: m.id }))!.id;
    await acceptOrder(a.user.id, o.id);
    const old = await talk(a);
    await say(as(a.user.id), old, "The slot looks thin. Shall I turn it on its side?");
    await say(v, old, "Yes please.");
    expect([(await inbox(a.user.id)).length, (await hats(a.user.id)).unreadMessages]).toEqual([1, 1]);
    await giveUpOrder(a.user.id, o.id, "My printer broke");
    await drain();
    await acceptOrder(b.user.id, o.id);
    await expect(say(as(a.user.id), old)).rejects.toThrow(/^You no longer have this job/);
    // The maker cannot open that page any more, so it must not call for their attention.
    expect([(await inbox(a.user.id)).length, (await hats(a.user.id)).unreadMessages]).toEqual([0, 0]);
    const page = await orderView(v, o.code);
    expect(page).toMatchObject({ threadId: await talk(b), earlier: [{ id: old, name: "Coburg Prints" }] });
    expect(await readThread(v, old)).toMatchObject({ messages: { length: 2 }, ended: expect.stringMatching(/^Coburg Prints no longer has this job/) });
  });
});

describe("parts the slicer cannot price", () => {
  // Far larger than any printer in the reference data.
  const huge = binaryStl(boxTris(900, 700, 40));

  it("closes the file to everyone who was asked once the customer has picked a price", async () => {
    const [a, b] = [await maker("Coburg Prints", "coburg vic"), await maker("Preston Prints", "preston vic")], v = visitor();
    const f = await upload(v, huge, "table top.stl"), id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
    await drain();
    expect(await requestManualQuote(v, id, { email: "sam@example.test", note: "" })).toBe(2);
    const opens = () => Promise.all([a, b].map(async (m) => !!(await readableFile({ userId: m.user.id, visitorId: null }, f.id))));
    expect(await opens()).toEqual([true, true]);
    const [mq] = await db.select().from(schema.manualQuotes).where(eq(schema.manualQuotes.printerId, a.printerId));
    await answerManualQuote(a.user.id, mq.id, { itemsCents: 24000, shippingCents: 3500, productionDays: 5, note: "" });
    expect(await opens()).toEqual([true, true]);
    await chooseManualQuote(v, id, mq.id);
    expect(await opens()).toEqual([false, false]);
    await checkoutQuotes(v, { quoteIds: [id], contact: { name: "Sam Nguyen", email: "sam@example.test" }, shipTo: { name: "Sam Nguyen", line1: "1 Test St", line2: null, suburb: "Brunswick", state: "VIC", postcode: "3056" }, agreedTotalCents: 27500 });
    await pay(stripe, (await orders())[0].checkoutId);
    await drain();
    // Now it is an offer, to the one they picked.
    expect(await opens()).toEqual([true, false]);
  });

  it("falls back to a maker's own price instead of guessing", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const f = await upload(v, huge, "table top.stl");
    const id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
    await drain();
    const q = await getQuote(v, id);
    expect(q).toMatchObject({ status: "needs_manual", price: null });
    expect(q.problem).toMatch(/\w/);
    // The file is private until a maker is asked about it.
    expect(await readableFile({ userId: a.user.id, visitorId: null }, f.id)).toBeNull();
    expect(await requestManualQuote(v, id, { email: "sam@example.test", note: "Can be split in two." })).toBe(1);
    expect(await readableFile({ userId: a.user.id, visitorId: null }, f.id)).not.toBeNull();
    const [mq] = await db.select().from(schema.manualQuotes);
    const stranger = await maker("Hobart Prints", "hobart tas");
    await expect(answerManualQuote(stranger.user.id, mq.id, { itemsCents: 1, shippingCents: 0, productionDays: 1, note: "" })).rejects.toThrow(/could not find/);
    await answerManualQuote(a.user.id, mq.id, { itemsCents: 24000, shippingCents: 3500, productionDays: 5, note: "Printed in four pieces and joined." });
    await chooseManualQuote(v, id, mq.id);
    const done = await getQuote(v, id);
    expect(done).toMatchObject({ status: "priced", basis: "manual", printerId: a.printerId });
    expect(done.price).toMatchObject({ itemsCents: 24000, shippingCents: 3500, totalCents: 27500, platformFeeCents: 2400 });
    await checkoutQuotes(v, { quoteIds: [id], contact: { name: "Sam", email: "sam@example.test" }, shipTo: { name: "Sam", line1: "1 Test St", line2: null, suburb: "Brunswick", state: "VIC", postcode: "3056" }, agreedTotalCents: 27500 });
    const [o] = await orders();
    await pay(stripe, o.checkoutId);
    await drain();
    expect(await acceptOrder(a.user.id, o.id)).toMatchObject({ status: "accepted", totalCents: 27500 });
  });

  it("does not let an old hand price be used for a bigger job", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const id = await createQuote(v, { fileId: (await upload(v, huge, "table top.stl")).id }, await place("brunswick vic"));
    await drain();
    await requestManualQuote(v, id, { email: "sam@example.test", note: "" });
    const [mq] = await db.select().from(schema.manualQuotes);
    await answerManualQuote(a.user.id, mq.id, { itemsCents: 24000, shippingCents: 3500, productionDays: 5, note: "" });
    await updateQuote(v, id, { quantity: 100 });
    await expect(chooseManualQuote(v, id, mq.id)).rejects.toThrow(/no longer available/);
    expect(await getQuote(v, id)).toMatchObject({ status: "needs_manual", quantity: 100, price: null });
    // They can be asked again about the new job.
    expect(await requestManualQuote(v, id, { email: "sam@example.test", note: "" })).toBe(1);
  });

  it("holds a hand price to the suburb its postage was for, and lets the colour change", async () => {
    const a = await maker("Coburg Prints", "coburg vic"), b = await maker("Preston Prints", "preston vic");
    const v = visitor();
    const id = await createQuote(v, { fileId: (await upload(v, huge, "table top.stl")).id }, null);
    await drain();
    await expect(requestManualQuote(v, id, { email: "sam@example.test", note: "" })).rejects.toThrow(/suburb it is going to/);
    await updateQuote(v, id, { destination: { ...(await place("brunswick vic")), precision: "locality" } });
    expect(await requestManualQuote(v, id, { email: "sam@example.test", note: "" })).toBe(2);
    for (const m of await db.select().from(schema.manualQuotes)) await answerManualQuote((m.printerId === a.printerId ? a : b).user.id, m.id, { itemsCents: 24000, shippingCents: 3500, productionDays: 5, note: "" });
    const [mq] = await db.select().from(schema.manualQuotes).where(eq(schema.manualQuotes.printerId, a.printerId));
    await chooseManualQuote(v, id, mq.id);
    // A person priced it, so there is nothing to compare with other printers, and the slicer is never asked about a part it cannot read.
    let view = await quoteView(v, id);
    expect(view).toMatchObject({ status: "priced", basis: "manual", colour: "Black", others: [], askedWith: { email: "sam@example.test" }, price: { totalCents: 27500 } });
    expect(view.hand.map((h) => [h.maker, h.chosen]).sort()).toEqual([["Coburg Prints", true], ["Preston Prints", false]]);
    expect(await db.select().from(schema.slices)).toHaveLength(0);
    // The plastic is already on their shelf, so white costs the same as black. Pink they do not have.
    await updateQuote(v, id, { colour: "White" });
    await expect(updateQuote(v, id, { colour: "Pink" })).rejects.toThrow(/does not have that colour/);
    view = await quoteView(v, id);
    expect(view).toMatchObject({ basis: "manual", colour: "White", price: { totalCents: 27500 } });
    const to = (suburb: string, state: string, postcode: string) => checkoutQuotes(v, { quoteIds: [id], contact: { name: "Sam", email: "sam@example.test" }, shipTo: { name: "Sam", line1: "1 Test St", line2: null, suburb, state, postcode }, agreedTotalCents: 27500 });
    await expect(to("Fremantle", "WA", "6160")).rejects.toThrow(/priced for posting to Brunswick VIC 3056/);
    expect(await orders()).toHaveLength(0);
    await to("Brunswick", "VIC", "3056");
    expect(await orders()).toHaveLength(1);
    // Going back to the other prices keeps both answers.
    const again = await quoteView(v, (await updateQuote(v, id, { printerId: null })).id);
    expect(again).toMatchObject({ status: "manual_requested", printer: null, others: [] });
    expect(again.hand).toHaveLength(2);
  });

  it("offers the other way of getting it when nobody nearby does the first one", async () => {
    await maker("Coburg Prints", "coburg vic", { profile: { offersShipping: false, offersCollection: true, collectionNotes: "Evenings" } });
    const v = visitor();
    const id = await createQuote(v, { fileId: (await upload(v, binaryStl(boxTris(31, 22, 9)), "spacer.stl")).id }, await place("brunswick vic"));
    await drain();
    const stuck = await quoteView(v, id);
    expect(stuck).toMatchObject({ status: "needs_manual", problem: expect.stringMatching(/can post it/), otherWay: { method: "collect", suburb: "Coburg", state: "VIC" } });
    await updateQuote(v, id, { delivery: "collect", shippingRateId: null });
    await drain();
    expect(await quoteView(v, id)).toMatchObject({ status: "priced", delivery: "collect", otherWay: null, price: { shippingCents: 0 } });
  });

});
