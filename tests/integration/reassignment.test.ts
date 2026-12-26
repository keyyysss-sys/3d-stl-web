import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { cancelOrder, keepWaiting } from "@/server/orders/customer";
import { acceptOrder, declineOrder, giveUpOrder, startPrinting } from "@/server/orders/maker";
import { makerJob } from "@/server/orders/maker-view";
import { setMakerPaused } from "@/server/people/makers";
import { getQuote } from "@/server/quotes/service";
import { bought, emails, openShop, order } from "./shop";
import { drain, maker } from "./world";

const stripe = openShop();

describe("when a maker is not available", () => {
  it("moves to the next nearest compatible maker when the first declines, at the same price", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    // Nearer than Geelong but cannot take it: no PLA on the shelf.
    const c = await maker("Preston Prints", "preston vic");
    await db.update(schema.printerMaterials).set({ inStock: false }).where(eq(schema.printerMaterials.printerId, c.printerId));
    const { q, o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    const tried = await db.select().from(schema.assignments).orderBy(schema.assignments.attempt);
    expect(tried.map((t) => [t.makerId, t.status, t.reason])).toEqual([[a.id, "declined", "Too busy right now"], [b.id, "offered", null]]);
    // Who was asked before is not the next maker's business.
    const seen = await makerJob(b.user.id, o.code);
    expect(!seen.gone && seen.events.map((e) => e.message)).toEqual(["Sent to you."]);
    const next = await acceptOrder(b.user.id, o.id);
    expect(next).toMatchObject({ makerId: b.id, printerId: b.printerId, totalCents: q.price!.totalCents });
    expect(await emails()).toContain("order-reassigned");
    // The first maker can no longer touch it.
    await expect(startPrinting(a.user.id, o.id)).rejects.toThrow(/could not find/);
    await expect(acceptOrder(a.user.id, o.id)).rejects.toThrow(/no longer waiting/);
  });

  it("re-slices for the new maker's own printer", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Prusa Person", "geelong vic", { hourly: 300, printer: { modelId: "prusa-mk4s", nickname: "MK4S", hasEnclosure: false, hasFiltration: false, materials: [{ materialId: "pla", pricePerKgCents: 4000, inStock: true, colours: [{ name: "Black", hex: "#000000" }] }] } });
    const { q, o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    const [, second] = await db.select().from(schema.assignments).orderBy(schema.assignments.attempt);
    expect(second.sliceId).not.toBe(q.sliceId);
    const [s] = await db.select({ model: schema.slicerProfiles.modelId }).from(schema.slices).innerJoin(schema.slicerProfiles, eq(schema.slicerProfiles.id, schema.slices.machineProfileId)).where(eq(schema.slices.id, second.sliceId!));
    expect(s.model).toBe("prusa-mk4s");
  });

  it("moves on when the deadline passes, and an early timer does nothing", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    const { o } = await bought(stripe);
    await drain({ hurry: ["order.offer-expired"] });
    expect((await db.select().from(schema.assignments))[0].status).toBe("offered");
    await db.update(schema.assignments).set({ respondBy: new Date(Date.now() - 1000) });
    await db.execute(sql`insert into jobs (id, kind, payload) select gen_random_uuid(), 'order.offer-expired', jsonb_build_object('assignmentId', id) from assignments`);
    await drain();
    const tried = await db.select().from(schema.assignments).orderBy(schema.assignments.attempt);
    expect(tried.map((t) => [t.makerId, t.status])).toEqual([[a.id, "expired"], [b.id, "offered"]]);
    await expect(acceptOrder(a.user.id, o.id)).rejects.toThrow();
  });

  it("hands work back when a maker pauses, and keeps jobs they already accepted", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    await bought(stripe);
    expect(await setMakerPaused(a.user.id, true)).toEqual({ handedBack: 1 });
    await drain();
    const o = await order();
    await acceptOrder(b.user.id, o.id);
    expect(await setMakerPaused(b.user.id, true)).toEqual({ handedBack: 0 });
    await startPrinting(b.user.id, o.id);
    expect((await order()).status).toBe("printing");
  });

  it("finds someone else when a maker pulls out after accepting", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const b = await maker("Geelong Prints", "geelong vic");
    const { o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await giveUpOrder(a.user.id, o.id, "Printer is out of action");
    await drain();
    expect(await order()).toMatchObject({ status: "finding_maker", makerId: null });
    await acceptOrder(b.user.id, o.id);
    expect((await order()).makerId).toBe(b.id);
  });

  it("puts the order on the waiting list when nobody is left, then offers it when someone appears", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    expect((await order()).status).toBe("waitlisted");
    expect(await emails()).toContain("order-waitlisted");
    const b = await maker("Geelong Prints", "geelong vic");
    await setMakerPaused(b.user.id, false);
    await drain();
    expect((await order()).status).toBe("finding_maker");
    await acceptOrder(b.user.id, o.id);
    // The customer never lost the ability to see their order.
    expect((await getQuote(v, o.quoteId!)).status).toBe("ordered");
  });

  it("asks the customer rather than charging more when everyone else is dearer", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Pricey Prints", "geelong vic", { hourly: 5000, rate: 4000 });
    const { v, o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    expect((await order()).status).toBe("needs_customer");
    await keepWaiting(o.id, v);
    expect((await order()).status).toBe("waitlisted");
    await cancelOrder(o.id, v);
    await drain();
    expect((await order()).status).toBe("refunded");
  });

  it("pays a replacement maker at least their own price, out of our commission", async () => {
    // Commission is charged on the print and never on postage. So a second maker with cheap printing
    // and dear postage can fit the price paid and still be owed more than the first would have been.
    const a = await maker("Coburg Prints", "coburg vic", { hourly: 3000 });
    const b = await maker("Geelong Prints", "geelong vic", { hourly: 100 });
    const { q, o } = await bought(stripe);
    const hours = q.price!.printSeconds / 3600;
    const cheaper = Math.floor(hours * 3000) - Math.ceil(hours * 100) - 40;
    expect(cheaper).toBeGreaterThan(200);
    await db.update(schema.makerShippingRates).set({ priceCents: q.price!.shippingCents + cheaper }).where(eq(schema.makerShippingRates.makerId, b.id));
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    const next = await acceptOrder(b.user.id, o.id);
    expect(next.totalCents).toBe(q.price!.totalCents);
    expect(next.price.earningsCents + next.platformFeeCents).toBe(next.totalCents);
    expect(next.price.earningsCents).toBeGreaterThan(q.price!.earningsCents);
    expect(next.platformFeeCents).toBeLessThan(q.price!.platformFeeCents);
    expect(next.platformFeeCents).toBeGreaterThanOrEqual(0);
  });
});
