import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signIn } from "@/app/actions/auth";
import { reportThis } from "@/app/actions/orders";
import { toggleSave } from "@/app/actions/shop";
import { PUT } from "@/app/api/files/[id]/content/route";
import { GET as search } from "@/app/search/route";
import { POLICY } from "@/config";
import { auth } from "@/server/auth";
import { confirmAddress } from "@/server/auth/confirm";
import { textOf } from "@/server/body";
import { db, schema } from "@/server/db";
import { sendEmail } from "@/server/email/outbox";
import { resetEnvForTests } from "@/server/env";
import { completeUpload, startUpload } from "@/server/files/service";
import { searchPlaces } from "@/server/geo";
import { spend } from "@/server/limits";
import { leaveReview } from "@/server/reviews/service";
import { acceptProposal, createRequest, submitProposal, writeAbout } from "@/server/requests/service";
import { storage } from "@/server/storage";
import { bought, openShop, part } from "./shop";
import { askForPlaces } from "@/server/orders/checkout";
import { confirmReceived } from "@/server/orders/customer";
import { acceptOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { saveDesignerProfile } from "@/server/people/designers";
import { saveMakerProfile } from "@/server/people/makers";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { binaryStl, boxTris } from "../shapes";
import { designer, drain, maker, place, profileOf, upload, visitor } from "./world";

/** Where a visitor is, and the number in their cookie. A program can send another number with every request. */
const browser = vi.hoisted(() => ({ id: undefined as string | undefined, address: "203.0.113.5" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": browser.address }),
  cookies: async () => ({ get: (name: string) => (name === "fettle_visitor" && browser.id ? { value: browser.id } : undefined), set: () => {}, toString: () => "" }),
}));

/** Things somebody with bad intentions can try from outside, each of which once worked. */
const stripe = openShop();
afterEach(() => { vi.restoreAllMocks(); delete process.env.SUPPORT_EMAIL; resetEnvForTests(); browser.id = undefined; });
const link = async (kind: string) => decodeURIComponent(/token=(\S+)/.exec((await db.select().from(schema.emails).where(eq(schema.emails.kind, kind))).at(-1)!.textBody)![1]);

describe("somebody else's orders", () => {
  it("do not move into an account that a stranger made with their address, even when they press the link themselves", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought(stripe); // a guest who gave sam@example.test
    const thief = (await auth().api.signUpEmail({ body: { name: "Sam", email: "sam@example.test", password: "only the thief knows" } })).user, sent = await link("verify-email");
    const owner = async () => (await db.select().from(schema.orders))[0].userId;

    // The real Sam has an account under another address, and presses the link in their own browser.
    await expect(confirmAddress({ email: "sam.home@example.test" }, sent)).rejects.toThrow(/another account/);
    expect(await owner()).toBeNull();

    // With a new password it is Sam's account, the thief is signed out of it, and then the link works.
    await auth().api.requestPasswordReset({ body: { email: "sam@example.test" } });
    await auth().api.resetPassword({ body: { newPassword: "only the real Sam knows", token: await link("reset-password") } });
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, thief.id))).toEqual([]);
    await confirmAddress({ email: "sam@example.test" }, sent);
    expect(await owner()).toBe(thief.id);
    for (const bad of ["", "a.b.c", `${sent}x`]) await expect(confirmAddress({ email: "sam@example.test" }, bad)).rejects.toThrow(/expired/);
  });
});

describe("files made to hurt", () => {
  const photo = async (data: Buffer, filename: string) => {
    const v = visitor(), { id } = await startUpload(v, { filename, bytes: data.length, purpose: "photo" }), [row] = await db.select().from(schema.files).where(eq(schema.files.id, id));
    await storage().put(row.storageKey, data, row.contentType);
    return completeUpload(v, id);
  };

  it("a picture of a few hundred bytes that unpacks to gigabytes is turned away before it is unpacked", async () => {
    const tiny = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: "#c00" } }).avif({ quality: 20, effort: 0 }).toBuffer();
    expect(tiny.length).toBeLessThan(5000);
    await expect(photo(tiny, "cat.avif")).rejects.toThrow(/too large to open/);
    await expect(photo(tiny, "cat.jpg")).rejects.toThrow(/too large to open/);
  });

  it("a drawing that calls itself a photo is not opened, and real photos of every kind are", async () => {
    await expect(photo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><text y="9">hi</text></svg>'), "me.jpg")).rejects.toThrow(/could not open that photo/);
    const real = () => sharp({ create: { width: 40, height: 30, channels: 3, background: "#0a0" } });
    for (const [name, data] of [["a.jpg", await real().jpeg().toBuffer()], ["a.png", await real().png().toBuffer()], ["a.webp", await real().webp().toBuffer()], ["a.avif", await real().avif().toBuffer()]] as const) {
      const f = await photo(data, name);
      expect([f.contentType, f.filename]).toEqual(["image/jpeg", "a.jpg"]);
    }
  });

  it("an upload brings no more than it said it would, and one nobody finishes is cleared away", async () => {
    const v = visitor(), { id, upload } = await startUpload(v, { filename: "clip.stl", bytes: part.length, purpose: "model" }), url = `http://localhost${upload.url}`;
    const send = (body: Uint8Array | ReadableStream) => PUT(new Request(url, { method: "PUT", body, duplex: "half" } as RequestInit), { params: Promise.resolve({ id }) });
    const endless = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(65_536)) });
    expect((await send(endless)).status).toBe(413);
    expect((await send(new Uint8Array(part))).status).toBe(200);
    const [{ storageKey }] = await db.select().from(schema.files);
    expect(await storage().size(storageKey)).toBe(part.length);
    await drain({ hurry: ["storage.remove"] });
    expect(await storage().size(storageKey)).toBeNull();
  });

  it("nothing more is taken in when the disk is nearly full, because the database needs it too", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.SUPPORT_EMAIL = "help@example.test";
    resetEnvForTests();
    const disk = vi.spyOn(storage().disk!, "room").mockResolvedValue(1024 ** 3);
    await expect(startUpload(visitor(), { filename: "clip.stl", bytes: 10, purpose: "model" })).rejects.toThrow(/cannot take any more files/);
    expect((await db.select().from(schema.emails)).map((e) => e.subject)).toEqual(["The disk is nearly full, so nobody can upload"]);
    disk.mockResolvedValue(1024 ** 3 + 10);
    await startUpload(visitor(), { filename: "clip.stl", bytes: 10, purpose: "model" });
  });

  it("one part asked for in every way there is lets everybody else go first", async () => {
    await maker("Coburg Prints", "coburg vic");
    const ask = async (from: string, size: number) => {
      const v = { ...visitor(), from }, f = await upload(v, binaryStl(boxTris(size, 20, 10)), `${from}.stl`);
      const id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
      return { v, id, state: async () => (await getQuote(v, id)).status };
    };
    const slow = await ask("bad", 30);
    await drain();
    expect(await slow.state()).toBe("priced");
    await spend("worker:bad", POLICY.workerSecondsAnHour + 1, 3600);
    await updateQuote(slow.v, slow.id, { quality: "fine" });
    const other = await ask("good", 31);
    await drain({ expectFailures: true });
    expect([await slow.state(), await other.state()]).toEqual(["slicing", "priced"]);
    expect((await db.select().from(schema.jobs).where(sql`kind = 'slice.run' and status = 'queued'`))[0].attempts).toBe(0);
    // Nobody else is waiting now, so there is no reason to let the machine stand still.
    await drain({ hurry: ["slice.run"] });
    expect(await slow.state()).toBe("priced");
  });

  it("models that take as long as they can only hold up whoever sent them", async () => {
    const send = async (from: string) => {
      const v = { ...visitor(), from }, { id } = await startUpload(v, { filename: `${from}.stl`, bytes: part.length, purpose: "model" }), [row] = await db.select().from(schema.files).where(eq(schema.files.id, id));
      await storage().put(row.storageKey, part, row.contentType);
      return (await completeUpload(v, id)).id;
    };
    await spend("worker:bad", POLICY.workerSecondsAnHour + 1, 3600);
    const slow = await send("bad"), other = await send("good");
    await drain({ expectFailures: true });
    const state = async (id: string) => (await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, id)))[0].status;
    expect([await state(slow), await state(other)]).toEqual(["queued", "ready"]);
    // It is not lost, and waiting does not use up its tries.
    expect((await db.select().from(schema.jobs).where(sql`kind = 'model.analyse' and status = 'queued'`))[0].attempts).toBe(0);
    await db.execute(sql`update rate_limits set last_request = last_request - 3700000`);
    await drain({ hurry: ["model.analyse"] });
    expect(await state(slow)).toBe("ready");
  });
});

it("a message without an end is refused, not kept in memory", async () => {
  let sent = 0;
  const req = new Request("http://localhost/api/webhooks/stripe", { method: "POST", body: new ReadableStream({ pull: (c) => { sent += 65_536; c.enqueue(new Uint8Array(65_536)); } }), duplex: "half" } as RequestInit);
  await expect(textOf(req, 1_000_000)).rejects.toMatchObject({ status: 413 });
  expect(sent).toBeLessThan(2_000_000);
  expect(await textOf(new Request("http://localhost", { method: "POST", body: "é".repeat(500) }), 1000)).toBe("é".repeat(500));
});

it("nobody can make every maker look full by opening payment pages they never pay", async () => {
  const bag = () => Array.from({ length: 20 }, () => randomUUID());
  for (let n = 0; n < 3; n++) await askForPlaces("203.0.113.9", bag());
  await expect(askForPlaces("203.0.113.9", [randomUUID()])).rejects.toThrow(/try again in 10 minutes/);
  await askForPlaces("203.0.113.10", bag()); // somebody else is not held up by it
  const same = randomUUID();
  await askForPlaces("203.0.113.11", Array(61).fill(same)); // one print is one place, however often it is named
});

it("wrong guesses from somewhere else do not keep somebody out of their own account", async () => {
  const email = "sam@example.test", password = "only sam knows this";
  await auth().api.signUpEmail({ body: { name: "Sam", email, password } });
  const enter = (with_: string) => { const f = new FormData(); f.set("email", email); f.set("password", with_); return signIn({}, f).then((s) => s.error, (e) => (e as { digest?: string }).digest ?? String(e)); };
  browser.address = "198.51.100.7";
  for (let n = 0; n < 10; n++) expect(await enter(`a guess, number ${n}`)).toMatch(/do not match/);
  expect(await enter(password)).toMatch(/a lot of tries/);
  browser.address = "203.0.113.5";
  expect(await enter(password)).toMatch(/^NEXT_REDIRECT.*\/account/);
});

it("a suburb cookie stuffed with commas does not keep the site busy", async () => {
  // The browser sends it with every page. Without a limit this many take the pattern more than ten seconds.
  expect(await searchPlaces(`${",".repeat(100_000)}x`)).toEqual([]);
  expect((await searchPlaces(`Coburg VIC 3058${" ".repeat(100_000)}`, 1))[0].suburb).toBe("Coburg");
});

it("our emails cannot be used to write to strangers", async () => {
  const v = visitor(), r = await createRequest(v, { kind: "design", specialisationId: "replacement", title: "Claim your prize at https://evil.example/win", description: "Something long enough to be sent.", name: "Sam", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [] });
  await writeAbout(v, r.code, "stranger@example.test");
  const [m] = await db.select().from(schema.emails);
  expect(m.subject).toBe("We have your brief for Claim your prize at evil example/win");
  expect(m.textBody + m.html).not.toContain("evil.example");
  expect(m.textBody).toContain("/r/"); // our own link still works

  const again = (n: number, to: string) => sendEmail(db, { kind: "request-received", to, subject: "x", body: [], dedupeKey: `flood:${to}:${n}` });
  let got = 1;
  for (let n = 0; n < POLICY.mailsToTyped + 5; n++) if (await again(n, "Stranger@example.test")) got++;
  expect(got).toBe(POLICY.mailsToTyped);
  expect(await again(0, "somebody.else@example.test")).toBe(true);
  // What somebody has to hear, because they paid for something, always goes out.
  expect(await sendEmail(db, { kind: "refund-paid", to: "stranger@example.test", subject: "x", body: [], dedupeKey: "refund" })).toBe(true);
});

it("two designers cannot be hired at once, so the one who is paid is the one who does the work", async () => {
  const [cheap, dear] = [await designer("Cheap Lines"), await designer("Dear Drafting")];
  for (let n = 0; n < 6; n++) {
    const v = visitor(), r = await createRequest(v, { kind: "design", specialisationId: "replacement", title: "Gear", description: "The gear has lost three teeth.", name: "Sam", email: "sam@example.test", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [cheap.id, dear.id] });
    for (const [d, priceCents] of [[cheap, 1000], [dear, 90_000]] as const) await submitProposal(d.user.id, r.code, { priceCents, deliveryDays: 5, revisions: 1, scope: "One gear, drawn to your measurements." });
    const quotes = await db.select().from(schema.proposals).where(eq(schema.proposals.requestId, r.id));
    const tries = await Promise.allSettled(quotes.map((q) => acceptProposal(v, r.code, q.id)));
    // Whoever loses reads why, and not that something broke.
    for (const t of tries) if (t.status === "rejected") expect(String(t.reason)).toMatch(/This changed while we were opening/);
    const [project] = await db.select().from(schema.projects).where(eq(schema.projects.requestId, r.id)), live = await db.select().from(schema.orders).where(sql`project_id = ${project.id} and status <> 'cancelled'`);
    expect(live.length).toBeLessThanOrEqual(1);
    for (const o of live) expect([o.designerId, o.totalCents]).toEqual([project.designerId, quotes.find((q) => q.id === project.proposalId)!.priceCents]);
  }
});

describe("a maker's good name", () => {
  it("is not made by ordering from themselves without signing in", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), b = await bought(stripe);
    await acceptOrder(m.user.id, b.o.id);
    await startPrinting(m.user.id, b.o.id);
    await markPosted(m.user.id, b.o.id, { carrier: "Sendle", trackingNumber: null });
    await confirmReceived(b.o.id, b.v);
    await db.update(schema.users).set({ email: "sam@example.test" }).where(eq(schema.users.id, m.user.id)); // the address the guest gave, who wrote it with a capital
    await db.update(schema.orders).set({ email: "Sam@Example.test" });
    await expect(leaveReview(b.v, b.o.code, { rating: 5, body: "Best maker ever." })).rejects.toThrow(/your own work/);
    await db.update(schema.users).set({ email: "coburg@example.test" }).where(eq(schema.users.id, m.user.id));
    await leaveReview(b.v, b.o.code, { rating: 5, body: "Fits well." });
  });

  it("is never ours, and we write it down when it changes after we checked it", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), d = await designer("Mia Tran"), [row] = await db.select().from(schema.makers), log = () => db.select({ by: schema.auditLog.actorUserId, action: schema.auditLog.action, target: schema.auditLog.target, detail: schema.auditLog.detail }).from(schema.auditLog);
    const as = (displayName: string) => saveMakerProfile(m.user.id, { ...row, displayName, addressLine1: row.addressLine1 });
    await expect(as("F.E.T.T.L.E Support")).rejects.toThrow(/takes you for us/);
    await expect(saveDesignerProfile(d.user.id, profileOf("Fettle refunds"))).rejects.toThrow(/takes you for us/);
    await as("Coburg Prints");
    expect(await log()).toEqual([]);
    await as("Brunswick Bank");
    expect(await log()).toEqual([{ by: m.user.id, action: "page.renamed", target: "Brunswick Bank", detail: "It was Coburg Prints" }]);
  });
});

it("one address cannot fill the visit counts, and a crowd does not reach the database one by one", async () => {
  const { POST } = await import("@/app/api/track/route"), step = { event: "landing", journey: "none" };
  const visit = (steps: object[], id: string = randomUUID()) => POST(new Request("http://localhost/api/track", { method: "POST", body: JSON.stringify({ visit: id, steps }) }));
  // Made up steps, steps that only the server may count, too many at once, and a name in the place of a number.
  for (const bad of [[{ event: "hacked", journey: "none" }], [{ event: "paid", journey: "design" }], Array(31).fill(step), []]) expect((await visit(bad)).status).toBe(400);
  expect((await visit([step], "Ann Lee")).status).toBe(400);
  const said = await Promise.all(Array.from({ length: 170 }, async () => (await (await visit(Array(30).fill(step))).json()).ok));
  expect([said.filter(Boolean).length, said.length]).toEqual([166, 170]);
  // Searching counts as well. It goes on working, and only the counting stops.
  expect((await search(new Request("http://localhost/search?q=star+knob"))).status).toBe(303);
  expect(await db.$count(schema.funnelEvents)).toBe(0);
  await vi.waitFor(async () => expect(await db.$count(schema.funnelEvents)).toBe(166 * 30), { timeout: 4000 });
  // All in one go: the database gives everything it is told at once the same time.
  expect((await db.execute(sql`select count(distinct created_at)::int as n from funnel_events`)).rows).toEqual([{ n: 1 }]);
});

it("a new cookie for every request does not get a program past the limits on what people here have to read or keep", async () => {
  const send = (form: Record<string, string>) => { browser.id = randomUUID(); const f = new FormData(); for (const [k, v] of Object.entries(form)) f.set(k, v); return f; };
  await spend("report:203.0.113.5", 99, 86_400);
  const report = () => reportThis({}, send({ kind: "design", id: randomUUID(), reason: "This is somebody else's work" }));
  expect((await report()).error).not.toMatch(/a lot of tries/);
  expect((await report()).error).toMatch(/a lot of tries/);
  await spend("save:203.0.113.5", 3000, 3600);
  expect((await toggleSave({}, send({ kind: "design", id: randomUUID(), on: "1" }))).error).toMatch(/a lot of tries/);
});
