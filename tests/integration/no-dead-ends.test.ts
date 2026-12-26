import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POLICY } from "@/config";
import { db, schema } from "@/server/db";
import { lookAgain, setSuspended, type Staff } from "@/server/admin/service";
import { parseKeys } from "@/server/auth/cookies";
import { bagIds, setInBag } from "@/server/bag";
import { readableFile } from "@/server/files/access";
import type { Viewer } from "@/server/files/service";
import { expireOffer, lookAtWaiting } from "@/server/orders/assign";
import { checkoutQuotes } from "@/server/orders/checkout";
import { askMakerAgain, cancelOrder, keepWaiting } from "@/server/orders/customer";
import { acceptOrder, declineOrder, giveUpOrder } from "@/server/orders/maker";
import { handQuotes } from "@/server/orders/maker-view";
import { orderView } from "@/server/orders/view";
import { setMakerPaused, whoPrints } from "@/server/people/makers";
import { answerManualQuote, chooseManualQuote, requestManualQuote } from "@/server/quotes/manual";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { briefsUnderWay } from "@/server/account";
import { sendMessage, threadFor } from "@/server/messages/service";
import { recordPaid } from "@/server/payments/service";
import { tellNobody } from "@/server/requests/asked";
import { briefsWaiting, designerBrief, designerWork } from "@/server/requests/designer-view";
import { acceptProposal, createRequest, declineInvite, getRequestForDesigner, inviteDesigners, submitProposal } from "@/server/requests/service";
import { requestView } from "@/server/requests/view";
import { quoteView } from "@/server/quotes/view";
import { forgetUnused } from "@/server/retention";
import { binaryStl, boxTris } from "../shapes";
import { bought, history, openShop, order } from "./shop";
import { designer, drain, maker, pay, place, upload, user, visitor } from "./world";

const stripe = openShop();
const A = schema.assignments;

const told = async (kind: string) => (await db.select({ subject: schema.emails.subject, body: schema.emails.textBody }).from(schema.emails).where(eq(schema.emails.kind, kind)).orderBy(schema.emails.createdAt)).map((e) => `${e.subject}\n${e.body}`);
const tried = async () => (await db.select({ maker: schema.makers.displayName, status: A.status }).from(A).innerJoin(schema.makers, eq(schema.makers.id, A.makerId)).orderBy(A.attempt)).map((t) => `${t.maker}: ${t.status}`);
/** What the clock does at the top of every hour. */
const hourly = async (times = 1) => { for (let i = 0; i < times; i++) { await lookAtWaiting(db); await drain({ hurry: ["quote.ask"] }); } };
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

describe("a part a person has to price", () => {
  // Far larger than any printer in the reference data.
  const huge = binaryStl(boxTris(900, 700, 40));
  const MQ = schema.manualQuotes, Q = schema.quotes;
  type M = Awaited<ReturnType<typeof maker>>;

  /** A part in front of a guest who needs a price from a person. */
  async function stuckPart() {
    const v = visitor(), f = await upload(v, huge, "table top.stl"), id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
    await drain();
    return { v, f, id };
  }
  const ask = async (v: Viewer, id: string) => { const n = await requestManualQuote(v, id, { email: "sam@example.test", note: "Can be split in two." }); await drain(); return n; };
  const row = async (m: M) => (await db.select().from(MQ).where(eq(MQ.printerId, m.printerId)))[0];
  const answer = async (m: M, cents = 24000) => { await answerManualQuote(m.user.id, (await row(m)).id, { itemsCents: cents, shippingCents: 3500, productionDays: 5, note: "In four pieces, joined." }); await drain(); };
  const pass = async (m: M) => { await answerManualQuote(m.user.id, (await row(m)).id, null); await drain(); };
  const asked = async () => (await db.select({ name: schema.makers.displayName }).from(MQ).innerJoin(schema.printers, eq(schema.printers.id, MQ.printerId)).innerJoin(schema.makers, eq(schema.makers.id, schema.printers.makerId)).orderBy(MQ.createdAt, schema.makers.displayName)).map((r) => r.name).sort();
  const near = () => Promise.all(["Coburg", "Preston", "Brunswick"].map((s) => maker(`${s} Prints`, `${s.toLowerCase()} vic`)));
  const admin = async (): Promise<Staff> => ({ id: (await user("Ada Admin", "admin")).id, role: "admin" });
  const aDayLater = () => db.execute(sql`update manual_quotes set created_at = created_at - interval '25 hours'`);
  const buy = (v: Viewer, id: string, cents = 27500) => checkoutQuotes(v, { quoteIds: [id], contact: { name: "Sam", email: "sam@example.test" }, shipTo: { name: "Sam", line1: "1 Test St", line2: null, suburb: "Brunswick", state: "VIC", postcode: "3056" }, agreedTotalCents: cents });

  it("goes to the next nearest maker when somebody passes, and the customer hears once when nobody is left", async () => {
    const [a, b, c] = await near(), d = await maker("Geelong Prints", "geelong vic"), { v, id } = await stuckPart();
    expect(await ask(v, id)).toBe(3);
    expect(await asked()).toEqual(["Brunswick Prints", "Coburg Prints", "Preston Prints"]);
    await pass(a);
    expect(await asked()).toContain("Geelong Prints");
    expect((await quoteView(v, id)).asking).toEqual({ looking: 3, asked: 4 });
    for (const m of [b, c, d]) await pass(m);
    expect((await quoteView(v, id)).asking).toEqual({ looking: 0, asked: 4 });
    const [mail] = await told("manual-quote-none");
    expect(mail).toMatch(/asked 4 makers/);
    await hourly(3);
    expect(await told("manual-quote-none")).toHaveLength(1);
    // Whoever passed is left alone. Somebody new is asked.
    const e = await maker("Ballarat Prints", "ballarat vic");
    await hourly();
    expect(await asked()).toHaveLength(5);
    await answer(e);
    expect((await quoteView(v, id)).hand.map((h) => h.maker)).toEqual(["Ballarat Prints"]);
    // Asking again does not go back to those who said no.
    await db.update(Q).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(Q.id, id));
    await updateQuote(v, id, {});
    await db.update(MQ).set({ answeredAt: new Date(Date.now() - 15 * 86_400_000) }).where(eq(MQ.printerId, e.printerId));
    expect(await ask(v, id)).toBe(1);
    expect(await row(e)).toMatchObject({ answeredAt: null, declinedAt: null });
  });

  it("asks somebody else as well when a day goes by, and still takes the late answer", async () => {
    const [a] = await near(), { v, id } = await stuckPart();
    await ask(v, id);
    await maker("Geelong Prints", "geelong vic");
    await hourly();
    expect(await asked()).toHaveLength(3);
    await aDayLater();
    await hourly();
    expect(await asked()).toHaveLength(4);
    await answer(a);
    expect((await quoteView(v, id)).hand).toHaveLength(1);
  });

  it("stops asking after a while, and says how it stands", async () => {
    for (let i = 0; i < POLICY.maxAsks + 2; i++) await maker(`Maker ${i}`, "coburg vic");
    const { v, id } = await stuckPart();
    await ask(v, id);
    for (let i = 0; i < 5; i++) { await aDayLater(); await hourly(); }
    expect(await asked()).toHaveLength(POLICY.maxAsks);
    expect(await told("manual-quote-none")).toHaveLength(1);
  });

  it("takes no price from somebody who is paused or suspended, and asks others instead", async () => {
    const [a, b] = await near(), d = await maker("Geelong Prints", "geelong vic"), { v, f, id } = await stuckPart();
    await ask(v, id);
    const opens = async (m: M) => !!(await readableFile({ userId: m.user.id, visitorId: null }, f.id));
    expect(await opens(a)).toBe(true);
    await setSuspended(await admin(), "maker", a.id, true, "Sent three broken parcels");
    await drain();
    expect(await opens(a)).toBe(false);
    await expect(answer(a)).rejects.toThrow(/suspended/);
    expect(await opens(d)).toBe(true);
    await setMakerPaused(b.user.id, true);
    await drain();
    await expect(answer(b)).rejects.toThrow(/paused/);
    // They can still say no, and can answer once they are open again.
    await setMakerPaused(b.user.id, false);
    await answer(b);
    expect((await quoteView(v, id)).hand.map((h) => h.maker)).toEqual(["Preston Prints"]);
  });

  it("never lets somebody pay a maker who can no longer do it", async () => {
    const [a, b, c] = await near(), { v, id } = await stuckPart();
    await ask(v, id);
    await answer(a);
    await answer(b, 26000);
    await setSuspended(await admin(), "maker", a.id, true, "Sent three broken parcels");
    await drain();
    expect((await quoteView(v, id)).hand.map((h) => h.maker)).toEqual(["Preston Prints"]);
    await expect(chooseManualQuote(v, id, (await row(a)).id)).rejects.toThrow(/Coburg Prints/);
    await chooseManualQuote(v, id, (await row(b)).id);
    await setInBag(v, id, true);
    await setMakerPaused(b.user.id, true);
    expect(await quoteView(v, id)).toMatchObject({ status: "priced", lost: "Preston Prints", printer: null });
    await expect(buy(v, id, 29500)).rejects.toThrow(/Preston Prints is not taking orders/);
    // Going back finds the others still at it.
    await updateQuote(v, id, { printerId: null });
    await drain();
    expect(await quoteView(v, id)).toMatchObject({ status: "manual_requested", lost: null, hand: [], asking: { looking: 1 } });
    await answer(c, 25000);
    await chooseManualQuote(v, id, (await row(c)).id);
    expect(await buy(v, id, 28500)).toMatchObject({ url: expect.any(String) });
  });

  it("promises no more people than there are", async () => {
    const { v, id } = await stuckPart(), says = async () => (await quoteView(v, id)).couldAsk;
    expect([await says(), await whoPrints(true)]).toEqual([0, "empty"]);
    const a = await maker("Coburg Prints", "coburg vic");
    expect([await says(), await whoPrints(true)]).toEqual([1, "open"]);
    await setMakerPaused(a.user.id, true);
    expect([await says(), await whoPrints(true)]).toEqual([0, "resting"]);
    await setMakerPaused(a.user.id, false);
    for (const [name, where] of [["Preston Prints", "preston vic"], ["Geelong Prints", "geelong vic"], ["Ballarat Prints", "ballarat vic"]]) await maker(name, where);
    expect(await says()).toBe(POLICY.asksAtOnce);
    expect(await ask(v, id)).toBe(POLICY.asksAtOnce);
  });

  it("keeps its word when there was nobody to ask", async () => {
    const { v, id } = await stuckPart();
    expect(await quoteView(v, id)).toMatchObject({ status: "needs_manual", couldAsk: 0 });
    expect(await ask(v, id)).toBe(0);
    expect(await quoteView(v, id)).toMatchObject({ status: "manual_requested", asking: { looking: 0, asked: 0 } });
    await hourly(2);
    // The page said so at the time.
    expect(await told("manual-quote-none")).toHaveLength(0);
    const a = await maker("Coburg Prints", "coburg vic");
    await hourly();
    await answer(a);
    expect((await told("manual-quote-answered"))[0]).toMatch(/Coburg Prints can print table top/);
  });

  it("goes back to the slicer when the right printer turns up", async () => {
    const v = visitor(), f = await upload(v, binaryStl(boxTris(30, 20, 10)), "spacer.stl"), id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
    await drain();
    expect(await ask(v, id)).toBe(0);
    await maker("Coburg Prints", "coburg vic");
    await hourly(2);
    expect(await getQuote(v, id)).toMatchObject({ status: "priced", basis: "sliced" });
    expect(await asked()).toEqual([]);
    expect((await told("waitlist-match"))[0]).toMatch(/\$\d/);
  });

  it("opens from the email on any device, and only with the right key", async () => {
    const [a] = await near(), { v, f, id } = await stuckPart();
    await ask(v, id);
    await answer(a);
    const key = /\/q\/([\w-]+)\/([\w-]+)/.exec((await told("manual-quote-answered"))[0])!;
    expect(key[1]).toBe(id);
    const phone: Viewer = { userId: null, visitorId: "another-browser", orderKeys: parseKeys(`${id}.${key[2]}`) }, thief: Viewer = { ...phone, orderKeys: parseKeys(`${id}.${"x".repeat(32)}`) };
    expect((await quoteView(phone, id)).hand).toHaveLength(1);
    expect(await readableFile(phone, f.id)).not.toBeNull();
    await expect(quoteView(thief, id)).rejects.toThrow(/could not find/);
    expect(await readableFile(thief, f.id)).toBeNull();
    // All the way to paying.
    await chooseManualQuote(phone, id, (await row(a)).id);
    await setInBag(phone, id, true);
    // Also before this browser has a cookie of its own.
    for (const visitorId of [phone.visitorId, null]) expect([await bagIds({ ...phone, visitorId }), await bagIds({ ...thief, visitorId })]).toEqual([[id], []]);
    expect(await buy(phone, id)).toMatchObject({ url: expect.any(String) });
  });

  it("takes no answer after the request has run out, and gives the customer two weeks to use a late one", async () => {
    const [a, b] = await near(), { v, id } = await stuckPart(), left = async () => ((await getQuote(v, id)).expiresAt.getTime() - Date.now()) / 86_400_000;
    await ask(v, id);
    await db.update(Q).set({ expiresAt: new Date(Date.now() + 3600_000) }).where(eq(Q.id, id));
    await answer(a);
    expect(await left()).toBeGreaterThan(13.9);
    await db.update(Q).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(Q.id, id));
    expect((await handQuotes((await db.select().from(schema.makers).where(eq(schema.makers.id, b.id)))[0])).open).toHaveLength(0);
    await expect(answer(b)).rejects.toThrow(/run out|no longer/);
    // An old price does not live on because somebody else gave a newer one.
    await db.update(MQ).set({ answeredAt: new Date(Date.now() - 15 * 86_400_000) }).where(eq(MQ.printerId, a.printerId));
    await db.update(Q).set({ expiresAt: new Date(Date.now() + 86_400_000) }).where(eq(Q.id, id));
    expect((await quoteView(v, id)).hand).toEqual([]);
    await expect(chooseManualQuote(v, id, (await row(a)).id)).rejects.toThrow(/no longer available/);
  });

  it("forgets the address it was going to write to", async () => {
    const { v, id } = await stuckPart();
    await ask(v, id);
    await db.execute(sql`update quotes set updated_at = now() - interval '61 days'`);
    await forgetUnused();
    for (const { table_name: t } of (await db.execute<{ table_name: string }>(sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows) {
      const { rows } = await db.execute(sql`select 1 from ${sql.identifier(t)} x where x::text ilike '%sam@example.test%'`);
      expect(rows, t).toHaveLength(0);
    }
  });
});

describe("a brief sent to designers", () => {
  const { designRequests: R, designers: De, projects: Proj, checkouts: C } = schema;
  type D = Awaited<ReturnType<typeof designer>>;
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
  const quote = { priceCents: 12000, deliveryDays: 4, scope: "Measure from photos, model the gear, supply STEP and STL.", revisions: 1 };
  const NAMES = ["Priya Designs", "Leo Draws", "Mina Makes", "Omar Studio", "Tess Models", "Quin CAD", "Uma Parts"];
  const some = async (n: number) => { const all: D[] = []; for (const name of NAMES.slice(0, n)) all.push(await designer(name)); return all; };
  /** Sam, signed in, sends a brief with a photo to these people. */
  const send = async (to: D[]) => {
    const sam = await user("Sam Nguyen"), v: Viewer = { ...visitor(), userId: sam.id }, photo = await upload(v, PNG, "broken gear.png", "photo");
    const r = await createRequest(v, { kind: "repair", specialisationId: "replacement", title: "Washing machine gear", description: "The plastic drive gear has lost three teeth.", name: "Sam Nguyen", email: "sam@example.test", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [photo.id], designerIds: to.map((d) => d.id) });
    return { v, sam, code: r.code, id: r.id, photo };
  };
  const seen = async (v: Viewer, code: string) => { const x = await requestView(v, code); return { who: x.asked.map((a) => `${a.name}: ${a.standing}`), room: x.room }; };
  const daysPass = (n: number) => db.execute(sql`update request_invites set created_at = created_at - make_interval(days => ${n})`).then(() => db.execute(sql`update threads set last_message_at = last_message_at - make_interval(days => ${n})`));
  const staff = async (): Promise<Staff> => ({ id: (await user("Alex Admin", "admin")).id, role: "admin" });
  const NOBODY = "brief-nobody";

  it("says so once when everybody has passed, and leaves room to ask others", async () => {
    const [a, b, c] = await some(3), { v, sam, code } = await send([a, b]);
    await declineInvite(a.user.id, code);
    expect(await told(NOBODY)).toEqual([]);
    expect(await seen(v, code)).toEqual({ who: ["Priya Designs: passed", "Leo Draws: looking"], room: 4 });
    expect(await briefsUnderWay(v)).toMatchObject([{ asked: 1, tried: 2, quotes: 0 }]);
    await declineInvite(b.user.id, code);
    for (let i = 0; i < 3; i++) await tellNobody(db);
    const [mail, ...more] = await told(NOBODY);
    expect(more).toEqual([]);
    expect(mail).toMatch(/Washing machine gear[^]*You asked 2 designers\. Neither can take it on/);
    expect(mail).toContain(`/r/${code}/`);
    expect(await db.select({ href: schema.notifications.href }).from(schema.notifications).where(eq(schema.notifications.userId, sam.id))).toEqual([{ href: `/requests/${code}` }]);
    expect(await seen(v, code)).toEqual({ who: ["Priya Designs: passed", "Leo Draws: passed"], room: 5 });
    expect(await briefsUnderWay(v)).toMatchObject([{ asked: 0, tried: 2, quotes: 0 }]);
    // The next one is a new round, so it is said again if they pass too.
    await inviteDesigners(v, code, [c.id]);
    expect(await seen(v, code)).toMatchObject({ room: 4 });
    await tellNobody(db);
    expect(await told(NOBODY)).toHaveLength(1);
    await declineInvite(c.user.id, code);
    expect((await told(NOBODY))[1]).toMatch(/You asked 3 designers\. None of them can take it on/);
    // Passing by mistake can still be undone.
    await declineInvite(c.user.id, code, true);
    expect(await seen(v, code)).toMatchObject({ who: ["Priya Designs: passed", "Leo Draws: passed", "Mina Makes: looking"], room: 4 });
  });

  it("does not wait for ever for somebody who does not answer, and still takes their late quote", async () => {
    const all = await some(7), five = all.slice(0, 5), { v, code } = await send(five);
    await expect(inviteDesigners(v, code, [all[5].id])).rejects.toThrow(/up to 5/);
    await daysPass(POLICY.designerDays - 1);
    await tellNobody(db);
    expect(await told(NOBODY)).toEqual([]);
    // One of them asks something, so they are clearly at it.
    const t = await threadFor({ requestId: (await db.select().from(R))[0].id, designerId: five[0].id });
    await sendMessage({ userId: five[0].user.id, visitorId: null }, t.id, { body: "How wide is the hole in the middle?", fileIds: [] });
    await daysPass(2);
    await tellNobody(db);
    expect(await told(NOBODY)).toEqual([]);
    expect(await seen(v, code)).toMatchObject({ who: ["Priya Designs: looking", "Leo Draws: quiet", "Mina Makes: quiet", "Omar Studio: quiet", "Tess Models: quiet"], room: 4 });
    await declineInvite(five[0].user.id, code);
    expect(await told(NOBODY)).toMatchObject([expect.stringMatching(/You asked 5 designers\. One cannot take it on and 4 have not answered yet/)]);
    expect(await briefsUnderWay(v)).toMatchObject([{ asked: 0, tried: 5 }]);
    await inviteDesigners(v, code, [all[5].id, all[6].id]);
    // The quiet ones may still answer.
    await submitProposal(five[1].user.id, code, quote);
    expect(await seen(v, code)).toMatchObject({ who: expect.arrayContaining(["Leo Draws: quoted", "Quin CAD: looking"]), room: 2 });
    await daysPass(60);
    expect(await seen(v, code)).toMatchObject({ who: expect.arrayContaining(["Leo Draws: quoted", "Quin CAD: quiet"]), room: 4 });
    await tellNobody(db);
    expect(await told(NOBODY)).toHaveLength(1);
  });

  it("does not start writing about briefs from long ago", async () => {
    const [a] = await some(1);
    await send([a]);
    await daysPass(90);
    await tellNobody(db);
    expect(await told(NOBODY)).toEqual([]);
  });

  it("takes nothing from a designer who may no longer work here, and says so to the customer", async () => {
    const [a, b] = await some(2), { v, code, id, photo } = await send([a, b]), boss = await staff();
    await submitProposal(a.user.id, code, quote);
    const [p] = await db.select().from(schema.proposals);
    const as = (d: D): Viewer => ({ userId: d.user.id, visitorId: null });
    await setSuspended(boss, "designer", a.id, true, "Work that was not theirs");
    expect(await seen(v, code)).toEqual({ who: ["Priya Designs: away", "Leo Draws: looking"], room: 4 });
    expect((await requestView(v, code)).asked[0].quote).toBeNull();
    expect(await briefsUnderWay(v)).toMatchObject([{ asked: 1, tried: 2, quotes: 0, lowest: null }]);
    await expect(acceptProposal(v, code, p.id)).rejects.toThrow(/Priya Designs is no longer taking work/);
    await expect(submitProposal(a.user.id, code, quote)).rejects.toThrow(/suspended/);
    expect([await readableFile(as(a), photo.id), !!(await readableFile(as(b), photo.id))]).toEqual([null, true]);
    expect(await designerBrief(a.user.id, code)).toMatchObject({ state: "away", filesOpen: false });
    const [row] = await db.select().from(De).where(eq(De.id, a.id));
    expect(await designerWork(row)).toMatchObject({ asked: [], quoted: [] });
    expect(await briefsWaiting(a.id)).toBe(0);
    // Nobody finds a message there any more, from either side.
    const t = await threadFor({ requestId: id, designerId: a.id });
    await expect(sendMessage(as(a), t.id, { body: "Write to me at my own address", fileIds: [] })).rejects.toThrow(/suspended/);
    await expect(sendMessage(v, t.id, { body: "Are you there?", fileIds: [] })).rejects.toThrow(/no longer takes work here/);
    expect(await told(NOBODY)).toEqual([]);
    await setSuspended(boss, "designer", b.id, true, "Work that was not theirs");
    expect(await told(NOBODY)).toMatchObject([expect.stringMatching(/You asked 2 designers\. Neither can take it on/)]);
    // Back again after another check, and the brief is where they left it.
    await db.update(De).set({ status: "active" }).where(eq(De.id, a.id));
    expect(await seen(v, code)).toMatchObject({ who: ["Priya Designs: quoted", "Leo Draws: away"], room: 4 });
    await getRequestForDesigner(a.user.id, code);
  });

  it("lets somebody who was hired finish, even if they may take nothing new", async () => {
    const [a] = await some(1), { v, code, id, photo } = await send([a]);
    await submitProposal(a.user.id, code, quote);
    await acceptProposal(v, code, (await db.select().from(schema.proposals))[0].id);
    await pay(stripe, (await order()).checkoutId);
    await drain();
    await setSuspended(await staff(), "designer", a.id, true, "Work that was not theirs");
    const as: Viewer = { userId: a.user.id, visitorId: null }, t = await threadFor({ requestId: id, designerId: a.id });
    expect(await readableFile(as, photo.id)).not.toBeNull();
    await sendMessage(as, t.id, { body: "The files will be with you tomorrow.", fileIds: [] });
    await sendMessage(v, t.id, { body: "Thank you.", fileIds: [] });
    expect((await order()).status).toBe("in_progress");
    expect(await told(NOBODY)).toEqual([]);
  });

  it("never takes money for a designer who may no longer work here", async () => {
    const [a, b] = await some(2), { v, code } = await send([a, b]), boss = await staff();
    for (const d of [a, b]) await submitProposal(d.user.id, code, quote);
    const props = await db.select().from(schema.proposals), theirs = (d: D) => props.find((p) => p.designerId === d.id)!.id;
    // The payment page is open when they are suspended, so it closes.
    await acceptProposal(v, code, theirs(a));
    await setSuspended(boss, "designer", a.id, true, "Work that was not theirs");
    expect([...stripe.sessions.values()].at(-1)!.status).toBe("expired");
    expect(await db.select({ s: C.status }).from(C)).toEqual([{ s: "expired" }]);
    // The other one's page could not be closed in time, and the customer pays.
    await acceptProposal(v, code, theirs(b));
    await db.update(De).set({ status: "suspended" }).where(eq(De.id, b.id));
    const [open] = await db.select().from(C).where(eq(C.status, "open")), [due] = await db.select().from(schema.payments).where(eq(schema.payments.checkoutId, open.id));
    expect(await recordPaid({ sessionId: due.sessionId!, paymentIntentId: "pi_1", chargeId: "ch_1", amountCents: due.amountCents, livemode: false })).toBe("late");
    expect((await db.select().from(schema.orders).where(eq(schema.orders.checkoutId, open.id)))[0]).toMatchObject({ status: "cancelled", placedAt: null });
    expect(await db.select().from(schema.refunds)).toMatchObject([{ amountCents: 12000, status: "approved", requestedBy: "system" }]);
    expect(await told("quote-accepted")).toEqual([]);
    // The brief is still theirs to give to somebody else.
    expect((await db.select().from(R))[0].status).toBe("open");
    expect((await db.select().from(Proj))[0].stage).toBe("awaiting_payment");
    expect(await seen(v, code)).toEqual({ who: ["Priya Designs: away", "Leo Draws: away"], room: 5 });
  });
});
