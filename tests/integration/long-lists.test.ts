import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { HOBBY_IDS } from "@/lib/hobbies";
import { printsUnderWay, unusedPrices } from "@/server/account";
import { staffOrder } from "@/server/admin/desk";
import { db, schema } from "@/server/db";
import type { Viewer } from "@/server/files/service";
import { searchPlaces } from "@/server/geo";
import { readThread, sendMessage, threadFor } from "@/server/messages/service";
import { acceptOrder } from "@/server/orders/maker";
import { handQuotes, makerJob, makerJobs } from "@/server/orders/maker-view";
import { orderView } from "@/server/orders/view";
import { listDesigners, setDesignerPaused } from "@/server/people/designers";
import { listMakers } from "@/server/people/makers";
import { designer as designerPage, hobbies, listedPages, maker as makerPage } from "@/server/public";
import { designerBrief, designerProject, designerWork } from "@/server/requests/designer-view";
import { createRequest, designerForUser, getRequestFor } from "@/server/requests/service";
import { requestView } from "@/server/requests/view";
import { bought, openShop } from "./shop";
import { designer, maker, profileOf, user, visitor } from "./world";

// Outside Next there is nothing to keep an answer in.
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const stripe = openShop();
const as = (userId: string): Viewer => ({ userId, visitorId: null });
const slugOf = async (id: string) => (await db.select({ slug: schema.designers.slug }).from(schema.designers).where(eq(schema.designers.id, id)))[0].slug;
/** Many designers at once, without going through the pages. */
async function crowd(n: number) {
  const people = await db.insert(schema.users).values(Array.from({ length: n }, (_, i) => ({ name: `Crowd ${i}`, email: `crowd.${i}.${randomUUID()}@example.test` }))).returning({ id: schema.users.id });
  const { specialisationIds: _, ...profile } = profileOf("Crowd");
  await db.insert(schema.designers).values(people.map((p, i) => ({ ...profile, userId: p.id, slug: `crowd-${i}`, displayName: `Crowd ${i}`, status: "active" as const })));
}

describe("a long conversation", () => {
  it("shows the newest messages first, says what it left out, and can go back to the very first", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), { v, o } = await bought(stripe);
    await acceptOrder(m.user.id, o.id);
    const id = (await threadFor({ orderId: o.id, makerId: m.id }))!.id, start = Date.now() - 3_600_000;
    // Every third message shares its moment with the one before, as messages in one second do.
    await db.insert(schema.messages).values(Array.from({ length: 1100 }, (_, i) => ({ threadId: id, sender: i % 2 ? "maker" as const : "customer" as const, body: `Message ${i + 1}`, createdAt: new Date(start + (i - (i % 3 === 2 ? 1 : 0)) * 1000) })));
    const said = async (who: Viewer, page?: number) => { const t = await readThread(who, id, page); return { ...t, numbers: t.messages.map((x) => Number(x.body.split(" ")[1])) }; };
    const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const sorted = (n: number[]) => n.toSorted((a, b) => a - b);

    const now = await said(v);
    expect(now.numbers.at(-1)).toBe(1100);
    expect(sorted(now.numbers)).toEqual(upTo(601, 1100));
    // Oldest to newest on the page.
    expect(now.messages.every((x, i) => !i || +x.at >= +now.messages[i - 1].at)).toBe(true);
    expect(now).toMatchObject({ page: 1, first: 601, total: 1100 });
    const before = await said(v, 2), oldest = await said(as(m.user.id), 3);
    expect([before.page, before.first, sorted(before.numbers)]).toEqual([2, 101, upTo(101, 600)]);
    expect([oldest.page, oldest.first, sorted(oldest.numbers)]).toEqual([3, 1, upTo(1, 100)]);
    // Asking for more than there is gives the last page, never an empty one.
    expect((await said(v, 9_999)).numbers).toEqual(oldest.numbers);

    // Staff settle arguments with these, so they get the newest ones too, and all the others.
    const staff = async (page?: number) => (await staffOrder(o.code, page))!, latest = await staff(), first = await staff(6);
    expect([latest.talk, latest.messages.length, latest.messages.at(-1)!.body]).toEqual([{ page: 1, first: 901, total: 1100 }, 200, "Message 1100"]);
    expect([first.talk, first.messages.length]).toEqual([{ page: 6, first: 1, total: 1100 }, 100]);
    expect(first.messages.some((x) => x.body === "Message 1")).toBe(true);

    await sendMessage(v, id, { body: "Message 1101", fileIds: [] });
    expect(await said(v)).toMatchObject({ first: 602, total: 1101, messages: { length: 500, 499: { body: "Message 1101", mine: true } } });
    await expect(readThread(visitor(), id, 2)).rejects.toThrow(/could not find/);
  });

  it("is simply all there when it is short", async () => {
    const d = await designer("Priya Designs"), v = visitor();
    const r = await createRequest(v, { kind: "repair", specialisationId: "replacement", title: "Gear", description: "It broke.", name: "Sam", urgency: "week", fileIds: [], designerIds: [d.id] });
    const id = (await threadFor({ requestId: r.id, designerId: d.id }))!.id;
    expect(await readThread(v, id)).toMatchObject({ messages: [], page: 1, total: 0 });
    await sendMessage(v, id, { body: "Hello", fileIds: [] });
    expect(await readThread(v, id, 2)).toMatchObject({ messages: [{ body: "Hello" }], page: 1, first: 1, total: 1 });
  });
});

describe("a site with many people on it", () => {
  it("has a page for every designer who takes work, however many there are, and for nobody else", async () => {
    const [last, paused, away, made] = [await designer("Zoe Last"), await designer("Paused Person"), await designer("Suspended Person"), await designer("Made Up")];
    const set = (id: string, to: Partial<typeof schema.designers.$inferInsert>) => db.update(schema.designers).set(to).where(eq(schema.designers.id, id));
    await crowd(520);
    // The last in every order the list knows.
    await set(last.id, { availability: "booked", createdAt: new Date() });
    await set(paused.id, { pausedAt: new Date() });
    await set(away.id, { status: "suspended" });
    await set(made.id, { isDemo: true });
    const page = async (id: string) => (await designerPage(await slugOf(id)))?.displayName ?? null;
    expect(await page(last.id)).toBe("Zoe Last");
    expect([await page(paused.id), await page(away.id), await page(made.id), await designerPage("nobody-here")]).toEqual([null, null, null, null]);
    // The page and the list say the same about somebody.
    const one = (await listDesigners({ includeDemo: false, limit: 1 }))[0];
    expect(await designerPage(one.slug)).toMatchObject(one);
  });

  it("counts people for each hobby the same way the lists do", async () => {
    const into = (n: number) => HOBBY_IDS.filter((_, i) => (i + n) % 3 === 0).slice(0, 3);
    for (let i = 0; i < 6; i++) {
      const m = await maker(`Maker ${i}`, "coburg vic", { profile: { into: into(i) } }), d = await designer(`Designer ${i}`), M = schema.makers, D = schema.designers;
      const odd = i === 1 ? { pausedAt: new Date() } : i === 2 ? { status: "suspended" as const } : i === 3 ? { isDemo: true } : {};
      await db.update(M).set({ ...odd, mat: "pink" }).where(eq(M.id, m.id));
      await db.update(D).set({ ...odd, into: into(i + 1) }).where(eq(D.id, d.id));
      // Live, but the only printer has not been checked, or is resting.
      if (i === 4) await db.update(schema.printers).set({ verification: "pending" }).where(eq(schema.printers.id, m.printerId));
      if (i === 5) await db.insert(schema.printers).values({ ...(await db.select().from(schema.printers).where(eq(schema.printers.id, m.printerId)))[0], id: randomUUID(), nickname: "Second" });
    }
    // Nothing stops the same hobby being saved twice. It is still one person.
    await db.update(schema.designers).set({ into: ["bikes", "bikes"] }).where(eq(schema.designers.displayName, "Designer 5"));
    const [ms, ds] = [await listMakers({ includeDemo: false, limit: 5000 }), await listDesigners({ includeDemo: false, limit: 5000 })], got = await hobbies();
    const has = (h: string) => (p: { into: string[] }) => p.into.includes(h);
    expect(ms.length + ds.length).toBe(5);
    expect(got.map((h) => [h.id, h.makers, h.designers])).toEqual(HOBBY_IDS.map((h) => [h, ms.filter(has(h)).length, ds.filter(has(h)).length]).filter(([, a, b]) => Number(a) + Number(b) > 0));
    expect(got.length).toBeGreaterThan(2);
  });

  it("keeps a job that is still to be made on the maker's list, whatever they finished since", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), { o, q } = await bought(stripe), O = schema.orders;
    await acceptOrder(m.user.id, o.id);
    const [row] = await db.select().from(O).where(eq(O.id, o.id)), [a] = await db.select().from(schema.assignments).where(eq(schema.assignments.orderId, o.id)), later = new Date(Date.now() + 60_000);
    const quotes = await db.insert(schema.quotes).values(Array.from({ length: 305 }, () => ({ ...q, id: randomUUID() }))).returning({ id: schema.quotes.id });
    const done = await db.insert(O).values(quotes.map((x, i) => ({ ...row, id: randomUUID(), code: `P-${1000 + i}`, quoteId: x.id, status: "completed" as const, updatedAt: later }))).returning({ id: O.id });
    await db.insert(schema.assignments).values(done.map((x) => ({ ...a, id: randomUUID(), orderId: x.id, status: "fulfilled" as const })));
    const jobs = await makerJobs((await db.select().from(schema.makers).where(eq(schema.makers.id, m.id)))[0]);
    expect([jobs.toMake.map((j) => j.code), jobs.done.length]).toEqual([[o.code], 25]);
  });

  it("keeps a print that waits for its customer on their page, however many others are on the way", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { v, o, q } = await bought(stripe);
    await db.update(schema.orders).set({ status: "needs_customer", arriveFrom: null, arriveTo: null }).where(eq(schema.orders.id, o.id));
    const quotes = await db.insert(schema.quotes).values(Array.from({ length: 65 }, () => ({ ...q, id: randomUUID() }))).returning({ id: schema.quotes.id });
    await db.insert(schema.orders).values(quotes.map((x, i) => ({ ...o, id: randomUUID(), code: `P-${1000 + i}`, quoteId: x.id, status: "waitlisted" as const, arriveTo: "2030-01-01" })));
    const coming = await printsUnderWay(v);
    expect([coming.length, coming[0].code]).toEqual([60, o.code]);
    expect(await printsUnderWay(v, 500)).toHaveLength(66);
  });

  it("keeps a price a maker worked out by hand on the page, however many prices came after it", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), { v, q } = await bought(stripe), week = new Date(Date.now() + 7 * 86_400_000);
    const rows = await db.insert(schema.quotes).values(Array.from({ length: 15 }, (_, i) => ({ ...q, id: randomUUID(), title: `Part ${i}`, status: i ? "priced" as const : "manual_requested" as const, expiresAt: week, updatedAt: new Date(Date.now() + i * 1000) }))).returning({ id: schema.quotes.id });
    await db.insert(schema.manualQuotes).values({ quoteId: rows[0].id, printerId: m.printerId, answeredAt: new Date(), itemsCents: 2400, shippingCents: 900, productionDays: 2 });
    const prices = await unusedPrices(v);
    expect([prices.length, prices[0].title, prices[0].offers, prices[1].title]).toEqual([12, "Part 0", 1, "Part 14"]);
  });

  it("keeps a part that is still to be priced on the maker's list, whatever they were asked since", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), { q } = await bought(stripe), MQ = schema.manualQuotes;
    const quotes = await db.insert(schema.quotes).values(Array.from({ length: 71 }, (_, i) => ({ ...q, id: randomUUID(), title: `Part ${i}`, status: "manual_requested" as const, expiresAt: new Date(Date.now() + 86_400_000) }))).returning({ id: schema.quotes.id });
    await db.insert(MQ).values(quotes.map((x, i) => ({ quoteId: x.id, printerId: m.printerId, declinedAt: i ? new Date() : null, createdAt: new Date(Date.now() - 86_400_000 + i * 1000) })));
    const { open, past } = await handQuotes((await db.select().from(schema.makers).where(eq(schema.makers.id, m.id)))[0]);
    expect([open.map((x) => x.title), past.length, past[0].title]).toEqual([["Part 0"], 59, "Part 70"]);
  });

  it("keeps a project that is still to be drawn on the designer's list, whatever they finished since", async () => {
    const d = await designer("Priya Designs"), R = schema.designRequests, n = 206, open = n - 1;
    await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    const requests = await db.insert(R).values(Array.from({ length: n }, (_, i) => ({ kind: "repair" as const, specialisationId: "replacement", title: "Gear", description: "It broke.", name: "Sam", urgency: "week" as const, accessTokenHash: "x", visitorId: "x", code: `B-${1000 + i}`, status: "hired" as const }))).returning({ id: R.id });
    const offers = await db.insert(schema.proposals).values(requests.map((r) => ({ requestId: r.id, designerId: d.id, priceCents: 9000, deliveryDays: 4, scope: "Model the gear.", revisions: 1, status: "accepted" as const }))).returning({ id: schema.proposals.id });
    // The one still being drawn is due last.
    const projects = await db.insert(schema.projects).values(requests.map((r, i) => ({ requestId: r.id, designerId: d.id, proposalId: offers[i].id, approvedAt: new Date(), stage: i === open ? "in_progress" as const : "settled" as const, dueOn: i === open ? "2031-01-01" : "2026-01-01" }))).returning({ id: schema.projects.id });
    await db.insert(schema.orders).values(projects.map((p, i) => ({ ...o, id: randomUUID(), code: `D-${1000 + i}`, kind: "design" as const, delivery: null, shipTo: null, makerId: null, printerId: null, quoteId: null, designerId: d.id, projectId: p.id, status: i === open ? "in_progress" as const : "completed" as const, updatedAt: new Date(Date.now() + i * 1000) })));
    const work = await designerWork((await designerForUser(d.user.id))!);
    expect([work.active.map((p) => p.code), work.done.length, work.done[0].code]).toEqual([["D-1205"], 199, "D-1204"]);
  });
});

describe("an address nobody was given", () => {
  const nul = "a\0b";
  it("looks like any other unknown code when it has a character in it that Postgres refuses", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), d = await designer("Priya Designs"), sam = await user("Sam"), v = visitor();
    const said = (what: Promise<unknown>) => what.then(() => "opened", (e: { status?: number; message: string }) => [e.status, e.message]);
    const tries: ((code: string) => Promise<unknown>)[] = [
      (c) => orderView(v, c), (c) => orderView(as(sam.id), c), (c) => requestView(v, c), (c) => getRequestFor(as(sam.id), c), (c) => makerJob(m.user.id, c), (c) => designerBrief(d.user.id, c), (c) => designerProject(d.user.id, c),
    ];
    for (const open of tries) {
      const unknown = await said(open("P-NOBODY1"));
      expect(unknown).toMatchObject([404, expect.stringMatching(/could not find/)]);
      expect(await said(open(nul)), open.toString()).toEqual(unknown);
    }
    expect([await designerPage(nul.replace("\0", "%00")), await makerPage(nul.replace("\0", "%00"))]).toEqual([null, null]);
  });

  it("opens an order for the same people as before and for nobody else", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe), stray = `${o.code.slice(0, 4)}\0${o.code.slice(4)}`;
    expect((await orderView(v, stray)).order.id).toBe(o.id);
    for (const who of [visitor(), as((await user("Nosy")).id), { ...visitor(), orderKeys: { [stray]: "x".repeat(32), [o.code]: "x".repeat(32) } }]) await expect(orderView(who, stray)).rejects.toThrow(/could not find/);
  });

  it("finds suburbs around it", async () => {
    expect(await searchPlaces(nul)).toEqual(await searchPlaces("ab"));
    expect((await searchPlaces("cob\0urg vic", 1))[0].suburb).toBe("Coburg");
  });
});

describe("somebody who hides their page for a while", () => {
  it("is not in the list for search engines, and no page links to theirs", async () => {
    const sam: Viewer = { ...visitor(), userId: (await user("Sam Nguyen")).id }, d = await designer("Priya Designs"), slug = await slugOf(d.id), path = `/designers/${slug}`;
    const r = await createRequest(sam, { kind: "design", specialisationId: "replacement", title: "A hook", description: "It holds a towel.", name: "Sam", email: "sam@example.test", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [d.id] });
    const seen = async () => ({ listed: (await listedPages()).some((p) => p.path === path), link: (await requestView(sam, r.code)).asked[0].page, opens: !!(await designerPage(slug)) });
    expect(await seen()).toEqual({ listed: true, link: path, opens: true });
    await setDesignerPaused(d.user.id, true);
    expect(await seen()).toEqual({ listed: false, link: undefined, opens: false });
  });
});
