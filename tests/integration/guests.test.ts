import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POLICY } from "@/config";
import { briefsUnderWay, pastOrders, printsUnderWay, savedThings, unusedPrices, waitingHere } from "@/server/account";
import { db, schema } from "@/server/db";
import { claimVisitorWork, type Viewer } from "@/server/files/service";
import { orderToken } from "@/server/orders/core";
import { answerManualQuote, chooseManualQuote, requestManualQuote, writeAboutPrice } from "@/server/quotes/manual";
import { createQuote, getQuote, quoteLink } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { acceptProposal, closeRequest, createRequest, declineInvite, submitProposal, writeAbout } from "@/server/requests/service";
import { requestView } from "@/server/requests/view";
import { forgetUnused } from "@/server/retention";
import { isSaved, setSaved } from "@/server/saved";
import { binaryStl, boxTris } from "../shapes";
import { bought, openShop, order, priced } from "./shop";
import { designer, drain, maker, pay, place, upload, user, visitor } from "./world";

const stripe = openShop();
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
const quote = { priceCents: 12000, deliveryDays: 4, scope: "Measure from photos, model the gear, supply STEP and STL.", revisions: 1 };
const later = (days: number) => new Date(Date.now() + days * 86_400_000);
const written = async (to: string) => (await db.select({ kind: schema.emails.kind, body: schema.emails.textBody }).from(schema.emails).where(eq(schema.emails.toEmail, to)).orderBy(schema.emails.createdAt)).map((m) => m);
const kinds = async (to: string) => (await written(to)).map((m) => m.kind);
/** Everybody we have written to. */
const post = async () => new Set((await db.select({ to: schema.emails.toEmail }).from(schema.emails)).map((m) => m.to));

const brief = (designerIds: string[], fileIds: string[] = []) => ({
  kind: "repair" as const, specialisationId: "replacement", title: "Washing machine gear", description: "The plastic drive gear has lost three teeth.", name: "Sam",
  whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week" as const, fileIds, designerIds,
});
const proposalFor = async (designerId: string) => (await db.select().from(schema.proposals).where(eq(schema.proposals.designerId, designerId)))[0].id;
/** Bigger than any printer here, so it is a person who has to work out the price. */
const huge = binaryStl(boxTris(900, 400, 20));
const byHand = async (v: Viewer) => {
  const id = await createQuote(v, { fileId: (await upload(v, huge, "table top.stl")).id }, await place("brunswick vic"));
  await drain();
  return id;
};

describe("a customer who has not told us their email", () => {
  it("gets quotes for a brief without leaving one, and is asked for it when hiring", async () => {
    const d = await designer("Priya Designs"), v = visitor(), stranger = visitor();
    const r = await createRequest(v, brief([d.id]));
    expect(await waitingHere(v)).toEqual({ any: true, answers: 0 });
    await submitProposal(d.user.id, r.code, quote);

    // The answer is on their page and in their list, and nobody has been written to but the designer.
    expect((await requestView(v, r.code)).asked[0].quote).toMatchObject({ priceCents: 12000 });
    expect(await briefsUnderWay(v)).toMatchObject([{ code: r.code, asked: 1, quotes: 1, lowest: 12000 }]);
    expect(await waitingHere(v)).toEqual({ any: true, answers: 1 });
    expect(await post()).toEqual(new Set([d.user.email]));
    expect(await briefsUnderWay(stranger)).toEqual([]);
    expect(await waitingHere(stranger)).toEqual({ any: false, answers: 0 });
    await expect(requestView(stranger, r.code)).rejects.toThrow(/could not find/);

    const p = await proposalFor(d.id);
    await expect(acceptProposal(v, r.code, p)).rejects.toThrow(/Enter your email/);
    expect(await db.select().from(schema.orders)).toEqual([]);
    expect(await db.select().from(schema.projects)).toEqual([]);

    await acceptProposal(v, r.code, p, "sam@example.test");
    const o = await order();
    expect(o).toMatchObject({ kind: "design", email: "sam@example.test", totalCents: 12000 });
    // Backing out and trying again asks for nothing twice.
    expect((await requestView(v, r.code)).request.email).toBe("sam@example.test");
    await pay(stripe, o.checkoutId);
    await drain();
    expect(await kinds("sam@example.test")).toContain("order-paid");
    expect(await waitingHere(v)).toEqual({ any: true, answers: 0 });
  });

  it("is written to only if they ask for it, and only at the address they gave last", async () => {
    const [a, b, c] = [await designer("Priya Designs"), await designer("Leo Draws"), await designer("Mina Makes")], v = visitor();
    const r = await createRequest(v, brief([a.id, b.id, c.id]));
    await expect(writeAbout(visitor(), r.code, "nosy@example.test")).rejects.toThrow(/could not find/);
    await submitProposal(a.user.id, r.code, quote);
    await writeAbout(v, r.code, "smam@example.test");
    // The first one was a typing mistake.
    await writeAbout(v, r.code, "sam@example.test");
    await writeAbout(v, r.code, "sam@example.test");
    await submitProposal(b.user.id, r.code, quote);
    expect(await kinds("smam@example.test")).toEqual(["request-received"]);
    expect(await kinds("sam@example.test")).toEqual(["request-received", "quote-received"]);
    expect((await written("sam@example.test"))[0].body).toContain(`/r/${r.code}/${orderToken(r.id)}`);
    await closeRequest(v, r.code);
    await expect(writeAbout(v, r.code, "sam@example.test")).rejects.toThrow();
  });

  it("hears on the page, and by email if they want, when every designer passes", async () => {
    const [a, b] = [await designer("Priya Designs"), await designer("Leo Draws")], v = visitor(), w = visitor();
    const quiet = await createRequest(v, brief([a.id])), asked = await createRequest(w, brief([b.id]));
    await writeAbout(w, asked.code, "wes@example.test");
    await declineInvite(a.user.id, quiet.code);
    await declineInvite(b.user.id, asked.code);
    expect((await requestView(v, quiet.code)).asked[0].standing).toBe("passed");
    expect(await kinds("wes@example.test")).toEqual(["request-received", "brief-nobody"]);
    expect(await post()).toEqual(new Set([a.user.email, b.user.email, "wes@example.test"]));
  });

  it("gets a price from a maker without leaving one", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), v = visitor(), id = await byHand(v);
    expect(await requestManualQuote(v, id, { note: "It holds a shelf." })).toBe(1);
    expect(await quoteView(v, id)).toMatchObject({ status: "manual_requested", askedWith: { email: null, note: "It holds a shelf." }, asking: { looking: 1 } });
    expect(await waitingHere(v)).toEqual({ any: true, answers: 0 });
    const [mq] = await db.select().from(schema.manualQuotes);
    await answerManualQuote(m.user.id, mq.id, { itemsCents: 2400, shippingCents: 900, productionDays: 2, note: "" });
    // A price from a person is a price. Without this, staff see people pay who never saw one.
    expect((await db.select().from(schema.funnelEvents)).map((e) => [e.event, e.journey])).toContainEqual(["quote_priced", "upload"]);
    expect(await post()).toEqual(new Set([m.user.email]));
    expect(await waitingHere(v)).toEqual({ any: true, answers: 1 });
    expect(await unusedPrices(v)).toMatchObject([{ id, offers: 1 }]);

    await expect(writeAboutPrice(visitor(), id, "nosy@example.test")).rejects.toThrow(/could not find/);
    await writeAboutPrice(v, id, "sam@example.test");
    expect((await quoteView(v, id)).askedWith.email).toBe("sam@example.test");
    await chooseManualQuote(v, id, mq.id);
    await expect(writeAboutPrice(v, id, "sam@example.test")).rejects.toThrow(/any more/);
    // Asking again later does not lose the address they gave.
    expect((await getQuote(v, id)).askEmail).toBe("sam@example.test");
  });

  it("is written to about a price once they have asked for that", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), v = visitor(), id = await byHand(v);
    await requestManualQuote(v, id, { note: "" });
    await writeAboutPrice(v, id, "sam@example.test");
    const [mq] = await db.select().from(schema.manualQuotes);
    await answerManualQuote(m.user.id, mq.id, { itemsCents: 2400, shippingCents: 900, productionDays: 2, note: "" });
    expect(await kinds("sam@example.test")).toEqual(["manual-quote-answered"]);
    expect((await written("sam@example.test"))[0].body).toContain(quoteLink(id));
  });
});

describe("what a browser remembers for somebody without an account", () => {
  it("lists their orders and prices, and opens the same list from private links on another device", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), d = await designer("Priya Designs"), { o } = await bought(stripe, v), q = await priced(v), r = await createRequest(v, brief([d.id]));
    const list = async (x: Viewer) => [(await printsUnderWay(x)).map((p) => p.code), (await unusedPrices(x)).map((p) => p.id), (await briefsUnderWay(x)).map((b) => b.code), (await pastOrders(x, 5)).orders.length];
    expect(await list(v)).toEqual([[o.code], [q.id], [r.code], 0]);
    expect(await list(visitor())).toEqual([[], [], [], 0]);
    expect(await list({ userId: null, visitorId: null })).toEqual([[], [], [], 0]);

    const key = quoteLink(q.id).split("/").at(-1)!, phone: Viewer = { ...visitor(), orderKeys: { [o.code]: orderToken(o.id), [r.code]: orderToken(r.id), [q.id]: key } };
    expect(await list(phone)).toEqual([[o.code], [q.id], [r.code], 0]);
    expect(await waitingHere(phone)).toEqual({ any: true, answers: 0 });
    // A key for one thing opens nothing else, and a guess opens nothing at all.
    expect(await list({ ...visitor(), orderKeys: { [o.code]: orderToken(r.id), [r.code]: orderToken(o.id), [q.id]: "x".repeat(key.length) } })).toEqual([[], [], [], 0]);
    // What somebody with an account did stays in the account, whichever browser it was.
    const sam = await user("Sam Nguyen");
    await claimVisitorWork(db, v.visitorId!, sam.id);
    expect(await list(v)).toEqual([[], [], [], 0]);
    expect(await list({ userId: sam.id, visitorId: null })).toEqual([[o.code], [q.id], [r.code], 0]);
  });

  it("moves into the account they make, which is also where we write from then on", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), d = await designer("Priya Designs"), v = visitor(), sam = await user("Sam Nguyen"), me: Viewer = { userId: sam.id, visitorId: null };
    const quiet = await createRequest(v, brief([d.id])), told = await createRequest(v, brief([d.id])), id = await byHand(v);
    await writeAbout(v, told.code, "other@example.test");
    await requestManualQuote(v, id, { note: "" });
    const design = { kind: "designer", id: d.id } as const, printer = { kind: "printer", id: m.printerId } as const;
    for (const x of [design, printer]) await setSaved(v, x, true);
    await setSaved(me, printer, true);

    await claimVisitorWork(db, v.visitorId!, sam.id);
    const emails = await db.select({ code: schema.designRequests.code, email: schema.designRequests.email }).from(schema.designRequests);
    expect(new Map(emails.map((r) => [r.code, r.email]))).toEqual(new Map([[quiet.code, sam.email], [told.code, "other@example.test"]]));
    expect((await getQuote(me, id)).askEmail).toBe(sam.email);
    const kept = await savedThings(me);
    expect([kept.designers.map((x) => x.id), kept.printers.map((x) => x.id)]).toEqual([[d.id], [m.printerId]]);
    expect(await db.select().from(schema.savedItems)).toHaveLength(2);
    // Hiring needs no email now.
    await submitProposal(d.user.id, quiet.code, quote);
    await acceptProposal(me, quiet.code, await proposalFor(d.id));
    expect((await order()).email).toBe(sam.email);
  });

  it("keeps things for later, apart from everybody else's", async () => {
    const d = await designer("Priya Designs"), v = visitor(), it = { kind: "designer", id: d.id } as const;
    // The second is somebody pressing again because the first answer never reached them.
    for (let n = 0; n < 2; n++) await setSaved(v, it, true);
    expect([await isSaved(v, it), await isSaved(visitor(), it), await isSaved({ userId: null, visitorId: null }, it)]).toEqual([true, false, false]);
    expect(await waitingHere(v)).toEqual({ any: true, answers: 0 });
    expect((await savedThings(v)).designers.map((x) => x.id)).toEqual([d.id]);
    for (let n = 0; n < 2; n++) await setSaved(v, it, false);
    expect(await isSaved(v, it)).toBe(false);
    expect(await waitingHere(v)).toEqual({ any: false, answers: 0 });
    await expect(setSaved({ userId: null, visitorId: null }, it, true)).rejects.toThrow(/allow cookies/);
  });
});

describe("briefs nobody was hired for", () => {
  it("go once they have been quiet for long enough, with their photos, and hired ones stay", async () => {
    const d = await designer("Priya Designs"), v = visitor(), photo = async () => (await upload(v, PNG, "gear.png", "photo")).id;
    const files = [await photo(), await photo(), await photo()];
    const [left, tried, hired] = [await createRequest(v, brief([d.id], [files[0]])), await createRequest(v, brief([d.id], [files[1]])), await createRequest(v, brief([d.id], [files[2]]))];
    for (const r of [tried, hired]) {
      await submitProposal(d.user.id, r.code, quote);
      const [p] = await db.select().from(schema.proposals).where(eq(schema.proposals.requestId, r.id));
      await acceptProposal(v, r.code, p.id, "sam@example.test");
    }
    const [paid] = await db.select({ o: schema.orders }).from(schema.orders).innerJoin(schema.projects, eq(schema.projects.id, schema.orders.projectId)).where(eq(schema.projects.requestId, hired.id));
    await pay(stripe, paid.o.checkoutId);
    await drain();
    await db.update(schema.checkouts).set({ status: "expired" }).where(eq(schema.checkouts.status, "open"));

    expect(await forgetUnused(later(POLICY.keepUnusedDays - 1))).toMatchObject({ briefs: 0 });
    expect(await forgetUnused(later(POLICY.keepUnusedDays + 1))).toEqual({ checkouts: 1, briefs: 2, quotes: 0, files: 2 });
    expect((await db.select().from(schema.designRequests)).map((r) => r.code)).toEqual([hired.code]);
    expect((await db.select().from(schema.files)).map((f) => f.id)).toEqual([files[2]]);
    expect(left.code).not.toBe(hired.code);
  });

  it("stay while somebody is still answering", async () => {
    const d = await designer("Priya Designs"), v = visitor(), r = await createRequest(v, brief([d.id]));
    await submitProposal(d.user.id, r.code, quote);
    await db.update(schema.proposals).set({ updatedAt: later(POLICY.keepUnusedDays) });
    expect((await forgetUnused(later(POLICY.keepUnusedDays + 1))).briefs).toBe(0);
    // What a guest saved outlasts it, but not for ever.
    await setSaved(v, { kind: "designer", id: d.id }, true);
    await forgetUnused(later(POLICY.keepStepsDays - 1));
    expect(await db.select().from(schema.savedItems)).toHaveLength(1);
    await forgetUnused(later(POLICY.keepStepsDays + 1));
    expect(await db.select().from(schema.savedItems)).toEqual([]);
  });
});
