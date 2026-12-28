import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { briefsUnderWay, hats, listingsBy, markSeen, news, pastOrders, printsUnderWay, unreadNews, unusedPrices } from "@/server/account";
import { submitDesign, withdrawDesign } from "@/server/catalogue/service";
import { db, schema } from "@/server/db";
import type { Viewer } from "@/server/files/service";
import { cancelOrder } from "@/server/orders/customer";
import { acceptOrder } from "@/server/orders/maker";
import { acceptProposal, closeRequest, copyRequest, createRequest, submitProposal, type NewRequest } from "@/server/requests/service";
import { designerBrief } from "@/server/requests/designer-view";
import { binaryStl, boxTris } from "../shapes";
import { bought, openShop, order, priced } from "./shop";
import { designer, drain, maker, pay, upload, user, visitor } from "./world";

const stripe = openShop();
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
/** Someone signed in, always in the same browser. */
const browsers = new Map<string, Viewer>();
const as = (u: { id: string }): Viewer => browsers.get(u.id) ?? browsers.set(u.id, { ...visitor(), userId: u.id }).get(u.id)!;
const brief = (o: Partial<NewRequest> = {}): NewRequest => ({
  kind: "repair", specialisationId: "replacement", title: "Washing machine gear", description: "The plastic drive gear has lost three teeth.", name: "Sam Nguyen", email: "sam@example.test",
  whatBroke: "Three teeth sheared off", productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [], ...o,
});
const quote = { priceCents: 12000, deliveryDays: 4, scope: "Measure from photos, model the gear, supply STEP and STL.", revisions: 1 };

describe("closing a brief", () => {
  it("turns quotes down, tells the designers and can be asked again", async () => {
    const sam = await user("Sam Nguyen"), other = await user("Someone Else");
    const d = await designer("Priya Designs"), e = await designer("Quiet Studio");
    const r = await createRequest(as(sam), brief({ designerIds: [d.id, e.id] }));
    await submitProposal(d.user.id, r.code, quote);
    const [p] = await db.select().from(schema.proposals);
    expect((await briefsUnderWay(as(sam)))[0]).toMatchObject({ code: r.code, asked: 2, quotes: 1, lowest: 12000 });

    await expect(closeRequest(as(other), r.code)).rejects.toThrow(/could not find/);
    await closeRequest(as(sam), r.code);

    expect(await briefsUnderWay(as(sam))).toEqual([]);
    expect((await db.select().from(schema.proposals))[0].status).toBe("declined");
    expect((await designerBrief(d.user.id, r.code)).state).toBe("closed");
    for (const x of [d, e]) expect((await news(x.user.id))[0].title).toBe("Washing machine gear is no longer needed");
    await expect(acceptProposal(as(sam), r.code, p.id)).rejects.toThrow();
    await expect(submitProposal(e.user.id, r.code, quote)).rejects.toThrow();
    await expect(closeRequest(as(sam), r.code)).rejects.toThrow();

    const again = await copyRequest(as(sam), r.code);
    expect(again.code).not.toBe(r.code);
    expect((await briefsUnderWay(as(sam))).map((b) => b.code)).toEqual([again.code]);
  });

  it("shuts a payment page that was left open, but not a brief someone was hired for", async () => {
    const sam = await user("Sam Nguyen"), d = await designer("Priya Designs");
    const hire = async (title: string) => {
      const r = await createRequest(as(sam), brief({ title, designerIds: [d.id] }));
      await submitProposal(d.user.id, r.code, quote);
      const [p] = await db.select().from(schema.proposals).innerJoin(schema.designRequests, eq(schema.designRequests.id, schema.proposals.requestId)).where(eq(schema.designRequests.code, r.code));
      await acceptProposal(as(sam), r.code, p.proposals.id);
      return r;
    };
    const left = await hire("Left at the till");
    await closeRequest(as(sam), left.code);
    expect((await order()).status).toBe("cancelled");
    expect([...stripe.sessions.values()].map((s) => s.status)).toEqual(["expired"]);

    const paid = await hire("Paid for");
    const [o] = (await db.select().from(schema.orders)).filter((x) => x.status === "awaiting_payment");
    await pay(stripe, o.checkoutId);
    await drain();
    await expect(closeRequest(as(sam), paid.code)).rejects.toThrow(/already hired/);
  });
});

describe("the account page", () => {
  it("follows a print from an unused price to a past order, for its owner only", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const sam = await user("Sam Nguyen"), other = await user("Someone Else");
    const q = await priced(as(sam));
    expect((await unusedPrices(as(sam))).map((p) => [p.id, p.totalCents])).toEqual([[q.id, q.price!.totalCents]]);
    expect(await unusedPrices(as(other))).toEqual([]);

    const { o } = await bought(stripe, as(sam));
    expect((await unusedPrices(as(sam))).map((p) => p.id)).toEqual([q.id]);
    expect((await printsUnderWay(as(sam))).map((p) => [p.code, p.status])).toEqual([[o.code, "finding_maker"]]);
    expect(await printsUnderWay(as(other))).toEqual([]);
    expect(await hats(sam.id)).toEqual({ maker: false, designer: false, listings: 0, unreadMessages: 0 });
    expect((await hats(m.user.id)).maker).toBe(true);

    await cancelOrder(o.id, as(sam));
    await drain();
    expect(await printsUnderWay(as(sam))).toEqual([]);
    const { orders, more } = await pastOrders(as(sam), 5);
    expect(more).toBe(false);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ code: o.code, refundedCents: o.totalCents, canRepeat: true });
    expect((await pastOrders(as(other), 5)).orders).toEqual([]);
  });

  it("clears only the notices for the page someone opens", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const sam = await user("Sam Nguyen");
    const { o } = await bought(stripe, as(sam));
    const before = await unreadNews(m.user.id);
    expect(before).toBeGreaterThan(0);
    await acceptOrder(m.user.id, o.id);
    expect((await news(sam.id))[0].title).toBe(`Coburg Prints accepted ${o.title}`);

    await markSeen(null, `/orders/${o.code}`);
    await markSeen(sam.id, "/orders/P-SOMETHING");
    expect(await unreadNews(sam.id)).toBeGreaterThan(0);
    await markSeen(sam.id, `/orders/${o.code}`);
    expect(await unreadNews(sam.id)).toBe(0);
    expect(await unreadNews(m.user.id)).toBe(before);
  });
});

describe("listing a design", () => {
  it("waits for a person, refuses copies, and only its creator can take it down", async () => {
    const ana = await user("Ana Creator"), other = await user("Someone Else");
    const send = async (u: { id: string }) => {
      const [model, image] = [await upload(as(u), binaryStl(boxTris(31.4, 22.6, 9.8)), "tray.stl"), await upload(as(u), PNG, "tray.png", "portfolio")];
      return submitDesign(u, as(u), { title: "Screw tray", summary: "Holds small screws while you work", description: "", categoryId: "workshop", licenceId: "authorised", creatorName: "Ana", sourceUrl: null, modelFileId: model.id, imageFileId: image.id, confirmsRights: true });
    };
    const id = await send(ana);
    await drain();
    expect((await listingsBy(ana.id))[0]).toMatchObject({ id, status: "pending_review", reading: "ready", printed: 0, note: null });
    await expect(send(other)).rejects.toThrow(/already sent us this exact file/);

    await expect(withdrawDesign(other.id, id)).rejects.toThrow(/not listed/);
    await withdrawDesign(ana.id, id);
    await expect(withdrawDesign(ana.id, id)).rejects.toThrow(/not listed/);
    expect((await listingsBy(ana.id))[0].status).toBe("hidden");
    expect(await send(ana)).not.toBe(id);
  });
});
