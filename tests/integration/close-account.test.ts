import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { uuidv7 } from "@/lib/ids";
import { askToMove, moveAccount } from "@/server/auth/move";
import { closeAccount } from "@/server/close-account";
import { everythingAbout } from "@/server/my-data";
import { getFile } from "@/server/files/service";
import { removeQuote } from "@/server/quotes/service";
import { forgetUnused } from "@/server/retention";
import { checkoutQuotes } from "@/server/orders/checkout";
import { db, schema } from "@/server/db";
import { confirmReceived } from "@/server/orders/customer";
import { orderView } from "@/server/orders/view";
import { acceptOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { startPayoutSetup } from "@/server/payments/service";
import { createRequest } from "@/server/requests/service";
import { leaveReview } from "@/server/reviews/service";
import { bought, home, openShop, order, priced } from "./shop";
import { designer, drain, maker, user, visitor } from "./world";

const stripe = openShop();

/** Every row stored anywhere, so nothing about a person can hide in a table this test forgot. */
async function everything(): Promise<string[]> {
  const { rows } = await db.execute<{ t: string }>(sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`);
  const all = await Promise.all(rows.map(async ({ t }) => (await db.execute<{ j: string }>(sql`select row_to_json(x)::text as j from ${sql.identifier(t)} x`)).rows.map((r) => `${t} ${r.j}`)));
  return all.flat().filter((r) => !/^(localities|slicer_profiles|rate_limits|jobs) /.test(r));
}

const holding = (rows: string[], ...words: string[]) => rows.filter((r) => words.some((w) => r.toLowerCase().includes(w.toLowerCase())));

async function finished(v: Parameters<typeof bought>[1], m: Awaited<ReturnType<typeof maker>>) {
  const { o } = await bought(stripe, v);
  await acceptOrder(m.user.id, o.id);
  await startPrinting(m.user.id, o.id);
  await markPosted(m.user.id, o.id, { carrier: "Australia Post", trackingNumber: "ABC123" });
  await confirmReceived(o.id, v!);
  await drain();
  return o;
}

describe("closing an account", () => {
  it("waits for what is under way, says what it would do, then forgets the customer and keeps the books", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), d = await designer("Priya Designs");
    const sam = await user("Sam Nguyen"), v = { ...visitor(), userId: sam.id };
    const { o } = await bought(stripe, v);
    expect(await closeAccount(sam.email, true)).toMatchObject({ stops: ["They have 1 unfinished order."], did: [] });

    await acceptOrder(m.user.id, o.id);
    await startPrinting(m.user.id, o.id);
    await markPosted(m.user.id, o.id, { carrier: "Australia Post", trackingNumber: "ABC123" });
    await confirmReceived(o.id, v);
    await drain();
    await leaveReview(v, o.code, { rating: 4, body: "Good and strong." });
    await priced(v);
    await createRequest(v, {
      kind: "repair", specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam Nguyen", email: "sam@example.test",
      whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [d.id],
    });
    await drain();

    const before = await everything();
    expect(holding(before, "1 Test Street").length).toBeGreaterThan(0);
    const plan = await closeAccount(sam.email.toUpperCase(), false);
    expect(plan.stops).toEqual([]);
    expect(plan.did.join("\n")).toMatch(/1 review[^]*1 order without[^]*1 brief[^]*1 price they never ordered/);
    expect(await everything()).toEqual(before);

    const [was] = await db.select().from(schema.orders);
    expect((await closeAccount(sam.email, true)).did).toEqual(plan.did);
    expect(holding(await everything(), "Nguyen", "1 Test Street", "sam@example", sam.email, v.visitorId!)).toEqual([]);
    const [now] = await db.select().from(schema.orders);
    expect(now).toMatchObject({ code: was.code, totalCents: was.totalCents, price: was.price, status: "completed", makerId: m.id, shipTo: { suburb: "Brunswick", state: "VIC", postcode: "3056" } });
    expect(await db.select().from(schema.users).where(eq(schema.users.id, sam.id))).toEqual([]);
    expect(await db.select().from(schema.reviews)).toMatchObject([{ rating: 4, body: "Good and strong.", authorName: "A customer" }]);
    // The browser that placed it can no longer open it.
    expect(await orderView(v, was.code).catch(() => null)).toBeNull();
    expect((await closeAccount(sam.email, true)).did).toEqual([]);
  });

  it("forgets every address they ever signed in with, and one they were about to move to", async () => {
    const sam = await user("Sam Nguyen"), link = async () => decodeURIComponent(/token=(\S+)/.exec((await db.select().from(schema.emails).where(eq(schema.emails.kind, "move-email"))).slice(-1)[0].textBody)![1]);
    await askToMove(sam.id, "second@example.test");
    await moveAccount(await link(), sam.id);
    await askToMove(sam.id, "third@example.test");
    expect((await closeAccount("second@example.test", true)).stops).toEqual([]);
    expect(holding(await everything(), sam.email, "second@example", "third@example")).toEqual([]);
  });

  it("takes a former member of staff out of the staff log, which nobody can change in any other way", async () => {
    const L = schema.auditLog, ada = await user("Ada Former");
    await db.insert(L).values({ actorUserId: ada.id, action: "user.role", target: ada.email, detail: "member, from the command line" });
    const refused = { cause: expect.objectContaining({ message: "audit_log is append-only" }) };
    await expect(db.update(L).set({ detail: "nothing happened" })).rejects.toMatchObject(refused);
    await expect(db.update(L).set({ target: "Closed account", action: "design.featured" })).rejects.toMatchObject(refused);
    await expect(db.update(L).set({ target: "somebody.else@example.test" })).rejects.toMatchObject(refused);
    await expect(db.delete(L)).rejects.toMatchObject(refused);
    expect((await closeAccount(ada.email, true)).stops).toEqual([]);
    expect(holding(await everything(), ada.email)).toEqual([]);
    expect((await db.select().from(L).orderBy(L.createdAt))[0]).toMatchObject({ action: "user.role", target: "Closed account", detail: "member, from the command line", actorUserId: null });
  });

  it("forgets a maker's address but keeps who was paid", async () => {
    const m = await maker("Coburg Prints", "coburg vic", { profile: { abn: "51824753556", bio: "Two printers in the shed." } });
    await finished({ ...visitor(), userId: null }, m);
    expect((await closeAccount(m.user.email, true)).stops).toEqual(["We still owe them for 1 job."]);
    await startPayoutSetup(m.user, "/maker/payouts");
    await db.update(schema.transfers).set({ status: "paid", providerTransferId: "tr_1", paidAt: new Date() });

    expect((await closeAccount(m.user.email, true)).stops).toEqual([]);
    expect(holding(await everything(), "Private Street", "in the shed", m.user.email)).toEqual([]);
    expect((await db.select().from(schema.makers))[0]).toMatchObject({ displayName: "Coburg Prints", abn: "51824753556", status: "draft", lat: null, publicLat: null });
    expect((await db.select().from(schema.transfers))[0].payeeUserId).toBe(m.user.id);
    expect((await db.select().from(schema.printers))[0].status).toBe("retired");
  });

  it("works for somebody who never had an account, and not for staff", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    await finished(visitor(), m);
    // They also asked for a price by hand, which keeps an address and a few words of its own.
    const [bought] = await db.select().from(schema.quotes);
    await db.insert(schema.quotes).values({ ...bought, id: uuidv7(), status: "manual_requested", askEmail: "Sam@Example.test", askNote: "It holds my shower door" });
    expect((await closeAccount("sam@example.test", true)).did.join()).toMatch(/1 order without/);
    expect(await order()).toMatchObject({ customerName: "Closed account", email: "closed@account.invalid" });
    expect(holding(await everything(), "shower door", "sam@example", "Sam@Example")).toEqual([]);
    const boss = await user("Alex Admin", "admin");
    expect((await closeAccount(boss.email, true)).stops.join()).toMatch(/They are staff/);
  });
});

describe("deleting your own account", () => {
  const proven = async (name: string) => { const u = await user(name); await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.id, u.id)); return u; };

  it("speaks to its owner, and waits while the bank is still looking into a payment", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), sam = await proven("Sam Nguyen"), v = { ...visitor(), userId: sam.id };
    const { o } = await bought(stripe, v);
    expect((await closeAccount(sam.email, true, "owner")).stops).toEqual(["You have 1 unfinished order."]);
    await acceptOrder(m.user.id, o.id);
    await startPrinting(m.user.id, o.id);
    await markPosted(m.user.id, o.id, { carrier: "Australia Post", trackingNumber: "ABC123" });
    await confirmReceived(o.id, v);
    const [p] = await db.select().from(schema.payments);
    await db.insert(schema.disputes).values({ paymentId: p.id, providerDisputeId: "dp_1", status: "needs_response", reason: "fraudulent", amountCents: 100 });
    expect((await closeAccount(sam.email, true, "owner")).stops).toEqual(["Your bank is still looking into 1 payment."]);
    await db.update(schema.disputes).set({ status: "won" });
    expect((await closeAccount(sam.email, true, "owner")).stops).toEqual([]);
    expect(holding(await everything(), "Nguyen", "1 Test Street", sam.email)).toEqual([]);
  });

  it("does not let somebody who signed up with your address wipe what you ordered with it", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const o = await finished(visitor(), m);
    const [thief] = await db.insert(schema.users).values({ name: "Not Sam", email: "sam@example.test" }).returning();
    const before = holding(await everything(), "1 Test Street").length, mail = (await db.select().from(schema.emails).where(eq(schema.emails.orderId, o.id))).length;
    expect(JSON.stringify(await everythingAbout(thief.id))).not.toMatch(/1 Test Street|FET-|Sam Nguyen/);
    expect((await closeAccount("sam@example.test", true, "owner")).stops).toEqual([]);
    expect(holding(await everything(), "1 Test Street").length).toBe(before);
    expect(await order()).toMatchObject({ customerName: "Sam Nguyen", email: "sam@example.test" });
    expect((await db.select().from(schema.emails).where(eq(schema.emails.orderId, o.id))).filter((e) => e.toEmail !== "closed@account.invalid")).toHaveLength(mail);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, thief.id))).toEqual([]);
  });

  it("closes a payment page that is still open, so nobody pays for an order without a name", async () => {
    await maker("Coburg Prints", "coburg vic");
    const sam = await proven("Sam Nguyen"), v = { ...visitor(), userId: sam.id }, q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact: { name: "Sam Nguyen", email: sam.email }, shipTo: home, agreedTotalCents: q.price!.totalCents });
    expect(await order()).toMatchObject({ status: "awaiting_payment" });
    expect((await closeAccount(sam.email, true, "owner")).stops).toEqual([]);
    expect(await order()).toMatchObject({ status: "cancelled", customerName: "Closed account" });
    expect((await db.select().from(schema.checkouts))[0]).toMatchObject({ status: "expired", name: "Closed account" });
  });
});

it("lets go of an unused price and its file, and only for the person whose it is", async () => {
  await maker("Coburg Prints", "coburg vic");
  const v = visitor(), a = await priced(v), fileId = a.modelFileId;
  await expect(removeQuote(visitor(), a.id)).rejects.toThrow(/could not find/);
  await removeQuote(v, a.id);
  expect(await db.select().from(schema.quotes)).toEqual([]);
  expect(await getFile(fileId)).toMatchObject({ ownerId: null, visitorId: null });
  // A file that only just arrived stays for a day, then it goes, long before the 60 days an unused one usually has.
  await forgetUnused();
  expect(await getFile(fileId)).toBeDefined();
  await forgetUnused(new Date(Date.now() + 25 * 3_600_000));
  expect(await getFile(fileId)).toBeUndefined();

  const { o } = await bought(stripe, v), [kept] = await db.select().from(schema.quotes);
  await expect(removeQuote(v, kept.id)).rejects.toThrow(/stays with your order/);
  expect((await order()).id).toBe(o.id);
});

it("gives somebody everything we hold about them, and nothing that opens a door or belongs to another person", async () => {
  const m = await maker("Coburg Prints", "coburg vic"), sam = await user("Sam Nguyen"), v = { ...visitor(), userId: sam.id };
  await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.id, sam.id));
  const o = await finished(v, m);
  await db.insert(schema.sessions).values({ userId: sam.id, token: "a-secret-session", expiresAt: new Date(Date.now() + 1e6), ipAddress: "203.0.113.9" });
  await askToMove(sam.id, "second@example.test");
  const [mine, makers] = await Promise.all([everythingAbout(sam.id), everythingAbout(m.user.id)]), text = JSON.stringify(mine);
  expect(mine).toMatchObject({ account: { email: sam.email }, orders: [{ code: o.code, customerName: "Sam Nguyen", shipTo: { line1: "1 Test Street" } }], signedInOn: [{ ipAddress: "203.0.113.9" }] });
  expect(mine.files.length).toBeGreaterThan(0);
  expect(text).not.toMatch(/a-secret-session|accessTokenHash|storageKey|"password"|token=/);
  expect(text).not.toContain(m.user.email);
  // The maker sees the job and what it paid, not who it was for.
  expect(makers).toMatchObject({ workshop: { displayName: "Coburg Prints", jobs: [{ order: o.code }] } });
  expect(JSON.stringify(makers)).not.toMatch(/Nguyen|1 Test Street|sam@example/);
});
