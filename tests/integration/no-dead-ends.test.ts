import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POLICY } from "@/config";
import { db, schema } from "@/server/db";
import { lookAgain, setSuspended, type Staff } from "@/server/admin/service";
import { checkWaitlist, expireOffer } from "@/server/orders/assign";
import { askMakerAgain, cancelOrder, keepWaiting } from "@/server/orders/customer";
import { acceptOrder, declineOrder, giveUpOrder } from "@/server/orders/maker";
import { orderView } from "@/server/orders/view";
import { setMakerPaused } from "@/server/people/makers";
import { bought, history, openShop, order } from "./shop";
import { drain, maker, user } from "./world";

const stripe = openShop();
const A = schema.assignments;

const told = async (kind: string) => (await db.select({ subject: schema.emails.subject, body: schema.emails.textBody }).from(schema.emails).where(eq(schema.emails.kind, kind)).orderBy(schema.emails.createdAt)).map((e) => `${e.subject}\n${e.body}`);
const tried = async () => (await db.select({ maker: schema.makers.displayName, status: A.status }).from(A).innerJoin(schema.makers, eq(schema.makers.id, A.makerId)).orderBy(A.attempt)).map((t) => `${t.maker}: ${t.status}`);
/** What the clock does at the top of every hour. */
const hourly = async (times = 1) => { for (let i = 0; i < times; i++) { await checkWaitlist(); await drain(); } };
const dayPasses = () => db.execute(sql`update assignments set created_at = created_at - interval '25 hours'`);

describe("an order that is waiting for a maker", () => {
  it("stays on the list when the customer chose to wait, however often we look", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Pricey Prints", "geelong vic", { hourly: 5000, rate: 4000 });
    const { v, o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    expect((await order()).status).toBe("needs_customer");
    await keepWaiting(o.id, v);
    await hourly(3);
    expect((await order()).status).toBe("waitlisted");
    expect(await told("order-needs-decision")).toHaveLength(1);
    // Somebody who can do it for that price joins.
    await maker("Geelong Prints", "geelong vic");
    await hourly();
    expect(await tried()).toEqual(["Coburg Prints: declined", "Geelong Prints: offered"]);
    expect((await order()).status).toBe("finding_maker");
  });

  it("looks again the moment the customer chooses to wait, because days may have gone by", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Pricey Prints", "geelong vic", { hourly: 5000, rate: 4000 });
    const { v, o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    await maker("Geelong Prints", "geelong vic");
    await keepWaiting(o.id, v);
    await drain();
    expect(await tried()).toEqual(["Coburg Prints: declined", "Geelong Prints: offered"]);
  });

  it("says once that nobody is free, not every hour that a maker nearby cannot post it", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    // Has the printer and the plastic, and no postage price that reaches the customer.
    const b = await maker("Geelong Prints", "geelong vic");
    await db.update(schema.makerShippingRates).set({ active: false }).where(eq(schema.makerShippingRates.makerId, b.id));
    await hourly(3);
    expect((await order()).status).toBe("waitlisted");
    expect(await told("order-waitlisted")).toHaveLength(1);
    expect(await history(o.id)).toEqual(["finding_maker", "note", "note", "waitlisted"]);
  });

  it("tells the customer who was asked once a maker comes free", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    await maker("Geelong Prints", "geelong vic");
    await hourly();
    expect(await told("order-reassigned")).toEqual([expect.stringMatching(/Geelong Prints in Geelong/)]);
    expect(await history(o.id)).toEqual(["finding_maker", "note", "note", "waitlisted", "finding_maker", "note"]);
  });

  it("looks at every order on the list, not only the ones that have waited longest", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "Too busy right now");
    await drain();
    // Thirty others in front that nobody can ever make.
    const { id: _q, ...quote } = (await db.select().from(schema.quotes).where(eq(schema.quotes.id, o.quoteId!)))[0], { id: _o, ...copy } = await order();
    for (let i = 0; i < 30; i++) {
      const [q] = await db.insert(schema.quotes).values(quote).returning();
      await db.insert(schema.orders).values({ ...copy, code: `P-OLD${i}`, quoteId: q.id, delivery: "collect", shipTo: null, placedAt: new Date(Date.now() - 3 * 86_400_000) });
    }
    await maker("Geelong Prints", "geelong vic");
    await hourly();
    expect((await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status).toBe("finding_maker");
  });

  it("keeps its promise after the limit, but only with makers nobody has asked yet", async () => {
    const makers = [];
    for (let i = 0; i < POLICY.maxOffers; i++) makers.push(await maker(`Maker ${i}`, "coburg vic"));
    const { v, o } = await bought(stripe);
    for (let i = 0; i < POLICY.maxOffers; i++) {
      const [now] = await db.select().from(A).where(and(eq(A.orderId, o.id), eq(A.status, "offered")));
      await db.update(A).set({ respondBy: new Date(Date.now() - 1000) }).where(eq(A.id, now.id));
      await expireOffer(now.id);
      await drain();
    }
    expect((await order()).status).toBe("waitlisted");
    expect((await told("order-waitlisted"))[0]).toMatch(/asked 6 makers/);
    expect((await orderView(v, o.code)).stuck).toEqual({ why: "asked", asked: 6 });
    // None of the six gets it a second time, not even the next day.
    await dayPasses();
    await hourly(2);
    expect(await tried()).toHaveLength(6);
    await maker("Geelong Prints", "geelong vic");
    await hourly();
    expect((await tried()).at(-1)).toBe("Geelong Prints: offered");
  });
});

describe("a paid order at a price one maker worked out by hand", () => {
  /** Paid, and with the maker who priced it. */
  async function byHand() {
    const m = await maker("Coburg Prints", "coburg vic");
    await maker("Geelong Prints", "geelong vic");
    const { v, o } = await bought(stripe);
    // The same order, as if Coburg had typed the price in.
    await db.update(schema.quotes).set({ basis: "manual", sliceId: null });
    return { m, v, o };
  }

  it("comes back to the customer with the truth when that maker says no", async () => {
    const { m, v, o } = await byHand();
    await declineOrder(m.user.id, o.id, "Too busy right now");
    await drain();
    expect((await order()).status).toBe("needs_customer");
    // Nobody else is asked, because it was never their price.
    expect(await tried()).toEqual(["Coburg Prints: declined"]);
    expect((await orderView(v, o.code)).stuck).toEqual({ why: "theirs", maker: "Coburg Prints" });
    const [mail] = await told("order-needs-decision");
    expect(mail).toMatch(/Coburg Prints cannot print/);
    expect(mail).not.toMatch(/wait|Others nearby/i);
    // There is nothing to wait for.
    await expect(keepWaiting(o.id, v)).rejects.toThrow(/only Coburg Prints/);
    await expect(askMakerAgain(o.id, v)).rejects.toThrow(/said no/);
    await cancelOrder(o.id, v);
    await drain();
    expect((await order()).status).toBe("refunded");
  });

  it("is not passed on when the maker hands it back, and nothing says it was", async () => {
    const { m, o } = await byHand();
    await acceptOrder(m.user.id, o.id);
    await giveUpOrder(m.user.id, o.id, "My printer broke");
    await drain();
    expect((await order()).status).toBe("needs_customer");
    expect((await db.select().from(schema.orderEvents)).map((e) => e.message).join("\n")).not.toMatch(/next nearest/);
  });

  it("can be taken back by staff, but not given to anybody else", async () => {
    const { m, v, o } = await byHand(), admin = await user("Ada Admin", "admin"), staff: Staff = { id: admin.id, role: "admin" };
    await acceptOrder(m.user.id, o.id);
    await lookAgain(staff, o.id);
    await drain();
    expect((await order()).status).toBe("needs_customer");
    expect(await tried()).toEqual(["Coburg Prints: withdrawn"]);
    expect((await orderView(v, o.code)).stuck).toEqual({ why: "theirs", maker: "Coburg Prints" });
    expect((await told("maker-order-withdrawn")).join()).not.toMatch(/someone else|another maker/);
    await expect(lookAgain(staff, o.id)).rejects.toThrow(/nobody else can/);
  });

  it("can go to the same maker again if they were only slow", async () => {
    const { m, v, o } = await byHand();
    await db.update(A).set({ respondBy: new Date(Date.now() - 1000) });
    await expireOffer((await db.select().from(A))[0].id);
    await drain();
    expect((await order()).status).toBe("needs_customer");
    expect((await orderView(v, o.code)).stuck).toEqual({ why: "slow", maker: "Coburg Prints" });
    expect((await told("order-needs-decision"))[0]).toMatch(/did not answer in time/);
    await askMakerAgain(o.id, v);
    await drain();
    expect(await tried()).toEqual(["Coburg Prints: expired", "Coburg Prints: offered"]);
    expect((await acceptOrder(m.user.id, o.id)).status).toBe("accepted");
  });

  it("waits for a maker who is away, and goes to them when they are back", async () => {
    const { m, v, o } = await byHand();
    await setMakerPaused(m.user.id, true);
    await drain();
    expect((await order()).status).toBe("waitlisted");
    expect((await orderView(v, o.code)).stuck).toEqual({ why: "away", maker: "Coburg Prints" });
    expect((await told("order-waitlisted"))[0]).toMatch(/Coburg Prints is away/);
    await hourly(2);
    expect(await told("order-waitlisted")).toHaveLength(1);
    await setMakerPaused(m.user.id, false);
    await drain();
    expect(await tried()).toEqual(["Coburg Prints: withdrawn", "Coburg Prints: offered"]);
    expect((await acceptOrder(m.user.id, o.id)).status).toBe("accepted");
  });

  it("stops waiting for a maker who may no longer work here", async () => {
    const { m, v, o } = await byHand(), admin = await user("Ada Admin", "admin"), staff: Staff = { id: admin.id, role: "admin" };
    await setMakerPaused(m.user.id, true);
    await drain();
    await setSuspended(staff, "maker", m.id, true, "Sent three broken parcels");
    await drain();
    expect((await order()).status).toBe("needs_customer");
    expect((await orderView(v, o.code)).stuck).toEqual({ why: "theirs", maker: "Coburg Prints" });
    // Why is between them and us.
    expect((await told("order-needs-decision")).join()).not.toMatch(/suspend|broken/i);
  });
});
