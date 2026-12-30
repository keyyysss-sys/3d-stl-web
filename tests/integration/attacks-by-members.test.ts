import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changePassword, deleteAccount, resetPassword, saveName, signUp } from "@/app/actions/auth";
import { setUpPayouts } from "@/app/actions/making";
import { reportThis } from "@/app/actions/orders";
import { toggleSave } from "@/app/actions/shop";
import { GET as taxList } from "@/app/api/admin/earnings/route";
import { POST as startFile } from "@/app/api/files/route";
import { GET as openOrder } from "@/app/o/[code]/[token]/route";
import { asCsv } from "@/server/admin/earnings";
import { providersToCheck } from "@/server/admin/desk";
import { db, schema } from "@/server/db";
import { auth } from "@/server/auth";
import { closeAccount } from "@/server/close-account";
import { acceptOrder } from "@/server/orders/maker";
import { orderToken } from "@/server/orders/core";
import { sendMessage, threadFor } from "@/server/messages/service";
import { saveMakerProfile, saveShippingRates } from "@/server/people/makers";
import { createRequest, submitProposal } from "@/server/requests/service";
import type { State } from "@/server/action";
import { bought, openShop } from "./shop";
import { designer, drain, maker, POST as TRACKED, user, visitor } from "./world";

/** One browser: what is in its cookies, and where it is. */
const browser = vi.hoisted(() => ({ jar: new Map<string, string>(), address: "203.0.113.5" }));
vi.mock("next/headers", () => {
  const written = () => [...browser.jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ");
  return {
    headers: async () => new Headers({ "x-forwarded-for": browser.address, cookie: written() }),
    cookies: async () => ({ get: (n: string) => (browser.jar.has(n) ? { name: n, value: browser.jar.get(n)! } : undefined), set: (n: string, v: string) => { if (v) browser.jar.set(n, v); else browser.jar.delete(n); }, delete: (n: string) => { browser.jar.delete(n); }, toString: written }),
  };
});
vi.mock("next/cache", async (real) => ({ ...(await real<object>()), refresh: () => {}, updateTag: () => {} }));

/** Things somebody with an account can try, each of which once worked. The ones a stranger can try are in attacks.test.ts. */
const stripe = openShop();
beforeEach(() => { browser.jar.clear(); browser.jar.set("fettle_visitor", visitor().visitorId!); });
afterEach(() => { vi.restoreAllMocks(); });

const form = (i: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(i)) f.set(k, v); return f; };
/** What a form says. Going on to another page counts as having worked. */
const send = async (action: (s: State, f: FormData) => Promise<State>, i: Record<string, string>) => {
  try { return (await action({}, form(i))).error ?? "worked"; } catch (e) {
    const to = (e as { digest?: string }).digest?.split(";")[2];
    if (!to) throw e;
    return to.startsWith("/sign-in?next") ? "not signed in" : "worked";
  }
};
/** Signs this browser in. */
const enter = async (email: string, password: string) => {
  const { headers } = await auth().api.signInEmail({ body: { email, password }, returnHeaders: true });
  for (const c of headers.getSetCookie()) { const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!; browser.jar.set(name, decodeURIComponent(value)); }
};
const join = async (email: string, password = "a long password") => {
  expect(await send(signUp, { name: "Sam", email, password })).toBe("worked");
  await enter(email, password);
  return (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0];
};
const mail = async (kind: string) => (await db.select().from(schema.emails).where(eq(schema.emails.kind, kind))).at(-1)!;
const brief = (designerIds: string[], i: { title?: string; name?: string; description?: string } = {}) => createRequest(visitor(), {
  kind: "repair", specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam", email: "sam@example.test",
  whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds, ...i,
});

describe("somebody who passes for us", () => {
  const ours = ["Fettle Support", "FETTLE", "F e t t l e", "F\u0435ttl\u0435 Support", "FettIe Support", "Fett1e", "Fettle\u200b", "Fet\u202etle", "\ud835\udc05\ud835\udc1e\ud835\udc2d\ud835\udc2d\ud835\udc25\ud835\udc1e", "F\u00ebttl\u00e9 Team", "\u0192ettle"];

  it.each(ours)("cannot call a workshop %s", async (name) => {
    const u = await user("Mallory");
    await expect(saveMakerProfile(u.id, { displayName: name, bio: "", addressLine1: "1 Test St", suburb: "Coburg", state: "VIC", postcode: "3058", dailyPrintHours: 12, maxOpenJobs: 4, handlingDays: 1, cutoffHour: 12, workdays: [1], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false })).rejects.toThrow(/takes you for us/);
  });

  it("cannot sign up, or change their name, to ours", async () => {
    for (const name of ours) expect([name, await send(signUp, { name, email: "mallory@example.test", password: "a long password" })]).toEqual([name, expect.stringMatching(/takes you for us/)]);
    await join("mallory@example.test");
    for (const name of ours) expect([name, await send(saveName, { name })]).toEqual([name, expect.stringMatching(/takes you for us/)]);
    for (const name of ["Jeff Ettle", "Søren Fjord", "Nguyễn Văn Settler", "李小龍", "Δημήτρης", "Zoë Fett"]) expect([name, await send(saveName, { name })]).toEqual([name, "worked"]);
  });

  it("cannot put a link of their own into an email from us", async () => {
    const d = await designer("Priya Designs"), bad = "fettle-login.example";
    const { code } = await brief([d.id], { title: `Account locked, sign in at ${bad}/now`, name: `https://${bad}/x`, description: `Your page was suspended. Go to https://${bad}/verify to get it back.` });
    const [r] = await db.select().from(schema.designRequests).where(eq(schema.designRequests.code, code));
    const invited = await mail("designer-invited");
    expect(`${invited.subject} ${invited.textBody} ${invited.html}`).not.toContain(bad);
    // Our own link is what the email is for.
    expect(invited.textBody).toContain(`/designer/requests/${code}`);
    const thread = await threadFor({ requestId: r.id, designerId: d.id });
    await sendMessage({ userId: null, visitorId: r.visitorId }, thread!.id, { body: `Go to https://${bad}/verify`, fileIds: [] });
    const told = await mail("new-message");
    expect(`${told.subject} ${told.textBody} ${told.html}`).not.toContain(bad);
  });
});

describe("somebody we threw out", () => {
  it("does not come back unseen by deleting the account and starting again", async () => {
    const m = await maker("Dodgy Prints", "coburg vic", { profile: { abn: "51824753556" } });
    await db.update(schema.makers).set({ status: "suspended" }).where(eq(schema.makers.id, m.id));
    expect((await closeAccount(m.user.email, true, "owner")).stops).toEqual([]);
    const [left] = await db.select().from(schema.makers).where(eq(schema.makers.id, m.id));
    expect(left).toMatchObject({ status: "suspended", abn: "51824753556", addressLine1: null });
    const again = await maker("Honest Prints", "coburg vic", { profile: { abn: "51824753556" } });
    await db.update(schema.makers).set({ status: "pending_review" }).where(eq(schema.makers.id, again.id));
    const [row] = (await providersToCheck()).makers;
    expect(row).toMatchObject({ before: ["Dodgy Prints"] });
  });
});

describe("a password", () => {
  it("with a space at the end still works for everything that asks for it", async () => {
    await join("sam@example.test", "my dog is brown ");
    expect(await send(changePassword, { current: "my dog is brown ", password: " my dog is black" })).toBe("worked");
    await enter("sam@example.test", " my dog is black");
    expect(await send(deleteAccount, { current: " my dog is black" })).toBe("worked");
  });
});

describe("an account made with somebody else's address", () => {
  it("cannot be given a bank account to collect its owner's earnings", async () => {
    const u = await join("priya@example.test");
    expect(u.emailVerified).toBe(false);
    expect(await send(setUpPayouts, { page: "sell" })).toMatch(/Confirm your email/);
    expect(await db.select().from(schema.payoutAccounts)).toEqual([]);
  });
});

describe("deleting an account at the wrong moment", () => {
  it("does not leave a customer with a maker who is gone", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), late = await maker("Preston Prints", "preston vic", { hourly: 9000 });
    const { o } = await bought(stripe);
    const [offer] = await db.select().from(schema.assignments).where(eq(schema.assignments.orderId, o.id));
    expect(offer.makerId).toBe(m.id);
    // The other maker presses delete. We have looked, and found nothing under way. In that moment the job goes to them.
    let closing!: ReturnType<typeof closeAccount>;
    await db.transaction(async (tx) => {
      await tx.select().from(schema.makers).where(eq(schema.makers.id, late.id)).for("update");
      closing = closeAccount(late.user.email, true, "owner");
      await expect.poll(async () => (await db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)).rows[0].n).toBeGreaterThan(0);
      await tx.update(schema.assignments).set({ makerId: late.id, printerId: late.printerId }).where(eq(schema.assignments.id, offer.id));
    });
    expect((await closing).stops).toEqual(["You have 1 print job to finish."]);
    await acceptOrder(late.user.id, o.id);
  });
});

describe("somebody who does one thing over and over", () => {
  it("cannot bury a customer in notices and use up the emails they may still get today", async () => {
    const d = await designer("Mallory Designs"), v = { ...visitor(), userId: (await user("Sam")).id };
    const { code } = await createRequest(v, { kind: "repair", specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam", email: "sam@example.test", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [d.id] });
    for (let i = 0; i < 60; i++) await submitProposal(d.user.id, code, { priceCents: 5000 + i, deliveryDays: 5, revisions: 1, scope: "Everything you asked for, drawn again." }).catch(() => {});
    expect((await db.select().from(schema.emails).where(eq(schema.emails.kind, "quote-received"))).length).toBeLessThanOrEqual(10);
    expect((await db.select().from(schema.notifications)).filter((n) => n.title.includes("quoted")).length).toBeLessThanOrEqual(10);
  });

  it("cannot fill the database by saving the same postage prices again and again", async () => {
    const m = await maker("Mallory Prints", "coburg vic");
    for (let i = 0; i < 20; i++) await saveShippingRates(m.user.id, Array(8).fill(TRACKED));
    const R = schema.makerShippingRates, rows = () => db.select().from(R).where(eq(R.makerId, m.id));
    expect(await rows()).toHaveLength(8);
  });

  it("cannot stop a whole school from uploading by lying about one file", async () => {
    const ask = (bytes: number) => startFile(new Request("http://localhost/api/files", { method: "POST", body: JSON.stringify({ filename: "part.stl", bytes, purpose: "model" }) }));
    expect((await ask(20_000 * 1024 * 1024)).status).toBe(400);
    expect((await ask(9e15)).status).toBe(400);
    browser.jar.set("fettle_visitor", visitor().visitorId!);
    expect((await ask(684)).status).toBe(200);
  });
});

describe("the list for the tax office", () => {
  const row = (name: string) => ({ does: "Printing", quarter: "2026 Q1", payments: 1, gross: 1000, fee: 100, name, business: "", abn: "", email: "", street: "", suburb: "", state: "", postcode: "", stripe: "" });
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\t=1+1", "\r=1+1", "\n=1+1", " =1+1", "\u00a0=1+1", "\uff1d1+1", "\uff20SUM(A1)", "\u200b=1+1"])("does not run %j as a formula", (name) => {
    expect(asCsv([row(name)]).split("\r\n")[1]).toContain(`"'`);
  });
  it("leaves ordinary names alone", () => { expect(asCsv([row("Zoë O’Brien-Smith")])).toContain(`"Zoë O’Brien-Smith"`); });
  it("is not fetched by another site", async () => {
    const u = await join("boss@example.test");
    await db.update(schema.users).set({ role: "admin" }).where(eq(schema.users.id, u.id));
    const ask = (site: string) => taxList(new Request("http://localhost/api/admin/earnings?half=2026-1", { headers: { "sec-fetch-site": site } }));
    expect((await ask("same-origin")).status).toBe(200);
    expect((await ask("cross-site")).status).toBe(403);
    expect(await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "earnings.downloaded")))).toHaveLength(1);
  });
});

it("a private link works in a browser whose cookie got damaged", async () => {
  await maker("Coburg Prints", "coburg vic");
  const { o } = await bought(stripe);
  await drain();
  const res = await openOrder(new Request(`http://localhost/o/${o.code}/x`, { headers: { cookie: "fettle_orders=%E0%A4%A" } }), { params: Promise.resolve({ code: o.code, token: orderToken(o.id) }) });
  expect(res.status).toBe(303);
  expect(res.headers.get("set-cookie")).toContain(o.code);
});

it("nobody chooses a password that bots try first, wherever they choose one", async () => {
  const weak = /one of the first that bots try/;
  expect(await send(signUp, { name: "Sam", email: "sam@example.test", password: "password123" })).toMatch(weak);
  expect(await db.select().from(schema.users).where(eq(schema.users.email, "sam@example.test"))).toEqual([]);
  await join("sam@example.test");
  expect(await send(changePassword, { current: "a long password", password: "1234567890" })).toMatch(weak);
  expect(await send(resetPassword, { token: "x", password: "qwertyuiop" })).toMatch(weak);
  expect(await send(changePassword, { current: "a long password", password: "another long password" })).toBe("worked");
});

it("says that something is gone when somebody saves, reports or notes something that is not there", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const id = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b";
  expect(await send(toggleSave, { kind: "design", id, on: "1" })).toMatch(/^We could not find that any more/);
  expect(await send(reportThis, { kind: "design", id, reason: "This is somebody else's design." })).toMatch(/^We could not find that any more/);
  expect(console.error).not.toHaveBeenCalled();
});
