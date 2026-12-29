import { readdir } from "node:fs/promises";
import { and, eq, inArray, like, ne, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { reviewDesign } from "@/server/admin/service";
import { submitDesign } from "@/server/catalogue/service";
import { db, schema } from "@/server/db";
import { deliverEmail, sendEmail } from "@/server/email/outbox";
import { claim, enqueue, markFailed } from "@/server/jobs/queue";
import { offerOrder } from "@/server/orders/assign";
import { checkoutQuotes, PriceChanged } from "@/server/orders/checkout";
import { cancelOrder } from "@/server/orders/customer";
import { acceptOrder, declineOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { findPrinters } from "@/server/matching/query";
import { analyseFile } from "@/server/mesh/service";
import { saveDesignerProfile } from "@/server/people/designers";
import { saveMakerProfile, savePrinter } from "@/server/people/makers";
import { askStudentsAgain } from "@/server/people/students";
import { PUT } from "@/app/api/files/[id]/content/route";
import { storage } from "@/server/storage";
import { createQuote, evaluate, getQuote, lineOf, refreshQuote } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { binaryStl, boxTris } from "../shapes";
import { env, resetEnvForTests } from "@/server/env";
import { completeUpload, startUpload } from "@/server/files/service";
import { POLICY } from "@/config";
import { uuidv7 } from "@/lib/ids";
import { bought, contact, home, openShop, ordersLike, priced } from "./shop";
import { designer, drain, maker, pay, place, profileOf, upload, user, visitor } from "./world";

/** What goes wrong only when many people are here at once, or when somebody presses a button twice. */
const stripe = openShop();

it("finds the maker whose printer is big enough, however many nearer ones are too small", async () => {
  for (let i = 0; i < 4; i++) await maker(`Small ${i}`, "brunswick vic", { printer: { modelId: "creality-k1" } });
  await maker("Large", "geelong vic");
  const from = await place("brunswick vic");
  // The small ones are 250 mm high and 220 wide. So the longest side of each of these goes in, and the part does not.
  for (const autoOrient of [true, false]) expect((await findPrinters({ need: { size: [230, 230, 100], materialId: "pla", autoOrient }, from, limit: 1 })).map((c) => c.makerName)).toEqual(["Large"]);
  expect((await findPrinters({ need: { size: [100, 100, 100], materialId: "pla", autoOrient: false }, from, limit: 1 }))[0].makerName).toMatch(/Small/);
});

/** The same print, paid by more people at the same moment. */
async function alsoPaid({ o, q }: { o: typeof schema.orders.$inferSelect; q: typeof schema.quotes.$inferSelect }, n: number) {
  const quotes = await db.insert(schema.quotes).values(Array.from({ length: n }, () => ({ ...q, id: uuidv7() }))).returning({ id: schema.quotes.id });
  // Whoever paid first is served first, and that goes by id.
  const ids = quotes.map(() => uuidv7()).sort();
  return ordersLike(o, quotes.map((x, i) => ({ id: ids[i], quoteId: x.id })));
}

it("never offers a maker more jobs than they said they can have, however many are paid at the same moment", async () => {
  const near = await maker("Coburg Prints", "coburg vic", { profile: { maxOpenJobs: 2 } }), far = await maker("Geelong Prints", "geelong vic", { profile: { maxOpenJobs: 2 } });
  const O = schema.orders, A = schema.assignments, more = await alsoPaid(await bought(stripe), 7);
  await Promise.all(more.map((x) => offerOrder(x.id)));
  await drain();
  const has = async (makerId: string) => db.$count(A, and(eq(A.makerId, makerId), eq(A.status, "offered")));
  // The near one is full first, the far one takes the next two, and the rest wait instead of being forgotten.
  expect([await has(near.id), await has(far.id)]).toEqual([2, 2]);
  expect(await db.$count(O, eq(O.status, "waitlisted"))).toBe(4);
});

it("takes no more payments for a maker than they have places, however many people press Pay together", async () => {
  await maker("Coburg Prints", "coburg vic", { profile: { maxOpenJobs: 2 } });
  await maker("Geelong Prints", "geelong vic", { profile: { maxOpenJobs: 2 }, hourly: 900 });
  const O = schema.orders, first = await priced(visitor()), buyers: { v: ReturnType<typeof visitor>; q: typeof first }[] = [];
  for (let i = 0; i < 6; i++) {
    const v = visitor(), [q] = await db.insert(schema.quotes).values({ ...first, id: uuidv7(), visitorId: v.visitorId! }).returning();
    buyers.push({ v, q });
  }
  const press = ({ v, q }: (typeof buyers)[number], agreedTotalCents = q.price!.totalCents) => checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents });
  const said = await Promise.allSettled(buyers.map((b) => press(b)));
  expect(said.filter((x) => x.status === "fulfilled")).toHaveLength(2);
  // Everybody else hears the next maker's price before they pay anything, and can take that one.
  const late = buyers.filter((_, i) => said[i].status === "rejected"), dearer = said.flatMap((x) => (x.status === "rejected" ? [x.reason] : []));
  expect(dearer.every((e) => e instanceof PriceChanged)).toBe(true);
  expect(dearer[0].message).toBe("Coburg Prints cannot take this any more. This is now the price from Geelong Prints in Geelong. Please check it and confirm again.");
  // A page that was opened and left lets go of its place after a while.
  const opened = (minutes: number) => db.update(O).set({ createdAt: new Date(Date.now() - minutes * 60_000) }).where(eq(O.status, "awaiting_payment"));
  const nearest = async () => (await evaluate((await db.select().from(schema.quotes).where(eq(schema.quotes.id, late[1].q.id)))[0])).printerId;
  expect(await nearest()).not.toBe(first.printerId);
  await opened(POLICY.placeKeptMinutes + 1);
  expect(await nearest()).toBe(first.printerId);
  await opened(0);
  await press(late[0], (await getQuote(late[0].v, late[0].q.id)).price!.totalCents);

  for (const o of await db.select().from(O).where(eq(O.status, "awaiting_payment"))) await pay(stripe, o.checkoutId);
  await drain();
  expect(await db.$count(schema.assignments, eq(schema.assignments.status, "offered"))).toBe(3);
  expect(await db.$count(O, inArray(O.status, ["needs_customer", "waitlisted"]))).toBe(0);
});

it("asks again when the print moves to another maker, even for the same price, and says so when everybody is busy", async () => {
  const near = await maker("Coburg Prints", "coburg vic"), far = await maker("Geelong Prints", "geelong vic");
  const v = visitor(), q = await priced(v), press = () => checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
  const busy = (id: string) => db.update(schema.makers).set({ pausedAt: null, maxOpenJobs: 1 }).where(eq(schema.makers.id, id));
  const other = async () => { const w = visitor(), x = await priced(w); await checkoutQuotes(w, { quoteIds: [x.id], contact, shipTo: home, agreedTotalCents: x.price!.totalCents }); };
  await busy(near.id);
  await other();
  await expect(press()).rejects.toThrow("Geelong Prints in Geelong");
  expect((await getQuote(v, q.id)).price!.totalCents).toBe(q.price!.totalCents);
  // Now there is nobody left, in this plastic or any other.
  await busy(far.id);
  await other();
  await expect(press()).rejects.toThrow("No available printer");
  const now = await quoteView(v, q.id), mat = now.materials.filter((m) => m.makers > 0);
  expect(mat.map((m) => m.id)).toContain(q.materialId);
  expect(mat.filter((m) => m.free)).toEqual([]);
});

it("does not let somebody's own open payment page stand in their way", async () => {
  await maker("Coburg Prints", "coburg vic", { profile: { maxOpenJobs: 1 } });
  await maker("Geelong Prints", "geelong vic", { profile: { maxOpenJobs: 1 }, hourly: 900 });
  const v = visitor(), one = await priced(v), two = await priced(v), O = schema.orders;
  const both = () => checkoutQuotes(v, { quoteIds: [one.id, two.id], contact, shipTo: home, agreedTotalCents: 0 }).catch((e) => e);
  // Two prints from one maker go in one parcel, which is one job. So they fit in the last place.
  const total = ((await both()) as PriceChanged).totalCents, pay2 = () => checkoutQuotes(v, { quoteIds: [one.id, two.id], contact, shipTo: home, agreedTotalCents: total });
  await pay2();
  // They come back to look at something, and press Pay once more.
  expect((await quoteView(v, one.id)).printer?.printerId).toBe(one.printerId);
  expect((await evaluate(await getQuote(v, one.id))).printerId).toBe(one.printerId);
  await pay2();
  const [open] = await db.select().from(O).where(eq(O.status, "awaiting_payment"));
  expect(await db.$count(O, eq(O.status, "awaiting_payment"))).toBe(2);
  // Paid, and the search for a maker does not trip over the place this very order keeps.
  await pay(stripe, open.checkoutId);
  await drain();
  const asked = await db.select().from(schema.assignments);
  expect(asked.map((x) => x.printerId)).toEqual([one.printerId, one.printerId]);
});

it("gives a waiting order to a maker as soon as they have room again, whichever way their last job ended", async () => {
  const m = await maker("Coburg Prints", "coburg vic", { profile: { maxOpenJobs: 1 } }), O = schema.orders;
  const first = await bought(stripe), { o } = first, [two, three, four] = await alsoPaid(first, 3);
  for (const x of [two, three, four]) await offerOrder(x.id);
  await drain();
  const now = async () => (await db.select({ id: O.id, status: O.status, asked: sql<boolean>`exists (select 1 from assignments a where a.order_id = orders.id and a.status = 'offered')` }).from(O).orderBy(O.id)).map((x) => (x.asked ? "asked" : x.status));
  expect(await now()).toEqual(["asked", "waitlisted", "waitlisted", "waitlisted"]);

  await acceptOrder(m.user.id, o.id);
  await startPrinting(m.user.id, o.id);
  await drain();
  expect((await now()).slice(1)).toEqual(["waitlisted", "waitlisted", "waitlisted"]);
  await markPosted(m.user.id, o.id, { carrier: "Australia Post", trackingNumber: "X1" });
  await drain();
  expect(await now()).toEqual(["dispatched", "asked", "waitlisted", "waitlisted"]);

  await declineOrder(m.user.id, two.id, "Too busy this week");
  await drain();
  expect(await now()).toEqual(["dispatched", "waitlisted", "asked", "waitlisted"]);

  await cancelOrder(three.id, { userId: null });
  await drain();
  expect((await now()).at(-1)).toBe("asked");
});

it("asks every student once a year, also when hundreds are due in the same two weeks", async () => {
  await designer("Mia Tran", undefined, { course: "Design", school: "College", email: "mia@example.edu.au" });
  await db.execute(sql`insert into users (id, name, email) select gen_random_uuid(), 'Student ' || n, 's' || n || '@example.test' from generate_series(1, 230) n`);
  await db.execute(sql`insert into designers (id, user_id, slug, display_name, headline, bio, years_experience, minimum_project_cents, suburb, state, postcode, status, course, school, school_email, school_confirmed_at)
    select gen_random_uuid(), u.id, 'student-' || u.email, u.name, 'x', '', 1, 5000, 'Brunswick', 'VIC', '3056', 'active', 'Design', 'College', split_part(u.email, '@', 1) || '@example.edu.au', now() - interval '360 days' from users u where u.email like 's%@example.test' and u.name like 'Student%'`);
  expect([await askStudentsAgain(), await askStudentsAgain(), await askStudentsAgain()]).toEqual([200, 30, 0]);
});

it("waits when Resend says we are too fast, and does not give an email up for that", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  resetEnvForTests();
  onTestFinished(() => { vi.unstubAllEnvs(); resetEnvForTests(); });
  await sendEmail(db, { kind: "welcome", to: "sam@example.test", subject: "Hello", body: ["Hi"], dedupeKey: "w:1" });
  await enqueue(db, "waitlist.check", {});
  const J = schema.jobs, [m] = await db.select().from(schema.emails), mail = eq(J.kind, "email.send"), [first] = await db.select().from(J).where(mail);
  const busy: typeof fetch = async () => new Response("slow down", { status: 429, headers: { "retry-after": "1" } });
  // More often than an email may fail.
  for (let i = 0; i < 8; i++) expect(await markFailed({ ...first, attempts: 1 }, await deliverEmail(m.id, busy).then(() => null, (e) => e))).toBe(false);
  const [j] = await db.select().from(J).where(mail);
  expect(j).toMatchObject({ status: "queued", attempts: 0 });
  // Everything else goes on, and no other email is tried before the time is up.
  await db.update(J).set({ runAt: new Date(0) });
  expect([(await claim("test"))?.kind, await claim("test")]).toEqual(["waitlist.check", null]);
  await new Promise((r) => setTimeout(r, 1000));
  expect((await claim("test"))?.kind).toBe("email.send");
});

it("saves a first profile once when the button is pressed twice", async () => {
  const [a, b] = [await user("Ana"), await user("Ben")], p = await place("brunswick vic");
  const ana = (displayName = "Ana") => ({ displayName, bio: "", addressLine1: "1 Road", suburb: p.suburb, state: p.state, postcode: p.postcode, dailyPrintHours: 12, maxOpenJobs: 4, handlingDays: 1, cutoffHour: 12, workdays: [1], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false });
  await Promise.all([1, 2, 3].map(() => saveMakerProfile(a.id, ana())));
  await Promise.all([1, 2, 3].map(() => saveDesignerProfile(b.id, profileOf("Ben"))));
  expect([await db.$count(schema.makers), await db.$count(schema.designers)]).toEqual([1, 1]);

  // Eight people with the same name join at the same moment. Each has a page of their own.
  const same = await Promise.all(Array.from({ length: 8 }, () => user("Sam")));
  await Promise.all(same.flatMap((u) => [saveDesignerProfile(u.id, profileOf("Sam")), saveMakerProfile(u.id, ana("Sam"))]));
  const own = [...(await db.select({ slug: schema.designers.slug }).from(schema.designers)), ...(await db.select({ slug: schema.makers.slug }).from(schema.makers))].map((r) => r.slug).filter((s) => s.startsWith("sam"));
  expect(own.sort()).toEqual(["sam", "sam-2", "sam-3", "sam-4", "sam-5", "sam-6", "sam-7", "sam-8"].flatMap((s) => [s, s]));
});

it("checks a printer again when it becomes another model", async () => {
  const m = await maker("Dana", "brunswick vic", { printer: { modelId: "creality-k1" } }), P = schema.printers;
  const said = await savePrinter(m.user.id, m.printerId, { modelId: "bambu-p1s", nickname: "Main", nozzleHardened: false, hasEnclosure: true, hasFiltration: true, limitations: "", hourlyRateCents: 400, setupFeeCents: 500, minimumJobCents: 0, materials: [{ materialId: "pla", pricePerKgCents: 4500, inStock: true, colours: [{ name: "Black", hex: "#1c1c1c" }] }] });
  expect([said.checking, (await db.select().from(P).where(eq(P.id, m.printerId)))[0].verification]).toEqual([true, "pending"]);
});

it("takes no link that is not an address, and tells a creator once that their design is listed", async () => {
  const u = await user("Cara"), s = await user("Staff", "admin"), v = { userId: u.id, visitorId: null };
  const model = await upload(v, binaryStl(boxTris(31.4, 22.6, 9.8)), "part.stl"), image = await upload(v, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), "a.png", "photo");
  const list = (sourceUrl: string | null) => submitDesign({ id: u.id }, v, { title: "A part", summary: "Something small", description: "", categoryId: "workshop", licenceId: "cc-by", modelFileId: model.id, imageFileId: image.id, sourceUrl, creatorName: "Cara", confirmsRights: true });
  for (const bad of ["https://", "http://a b", "https://%", "javascript:alert(1)"]) await expect(list(bad), bad).rejects.toThrow("link");
  const id = await list("https://example.com/part");
  await drain();
  await reviewDesign({ id: s.id, role: "admin" }, id, { approve: true, note: "" });
  await expect(reviewDesign({ id: s.id, role: "admin" }, id, { approve: true, note: "" })).rejects.toThrow("already");
  expect(await db.$count(schema.notifications, eq(schema.notifications.userId, u.id))).toBe(1);
});

it("works out the price somebody waits for before the prices others compare it with, and those before the catalogue", async () => {
  const p = await place("brunswick vic");
  for (const [n, modelId] of ["creality-k1", "bambu-p1s", "prusa-mk4s"].entries()) await maker(`Maker ${n}`, "brunswick vic", { printer: { modelId, hasEnclosure: true } });
  const model = async (size: number) => {
    const v = visitor(), file = await upload(v, binaryStl(boxTris(size, 20, 10)), `${size}.stl`);
    await analyseFile(file.id);
    const id = await createQuote(v, { fileId: file.id }, p);
    return () => quoteView(v, id);
  };
  await enqueue(db, "slice.run", { sliceId: "00000000-0000-0000-0000-000000000000" }, { dedupeKey: "slice:catalogue", background: true });
  await db.update(schema.jobs).set({ status: "done", finishedAt: new Date() }).where(ne(schema.jobs.dedupeKey, "slice:catalogue"));
  const looking = [await model(21), await model(22)];
  for (const look of looking) await look();
  const J = schema.jobs, waiting = await db.select({ key: J.dedupeKey, background: J.background }).from(J).where(and(eq(J.kind, "slice.run"), eq(J.status, "queued"))).orderBy(J.background, J.runAt);
  expect(waiting.map((w) => w.background)).toEqual([false, false, ...Array(waiting.length - 2).fill(true)]);
  expect([waiting.length > 4, waiting.at(-1)!.key]).toEqual([true, "slice:catalogue"]);
  // The page asks again and again, and that changes nothing.
  for (const look of looking) await look();
  expect(await db.select({ key: J.dedupeKey, background: J.background }).from(J).where(and(eq(J.kind, "slice.run"), eq(J.status, "queued"))).orderBy(J.background, J.runAt)).toEqual(waiting);
});

const streamOf = (parts: AsyncGenerator<Uint8Array>) => new ReadableStream({ async pull(c) { const { done, value } = await parts.next(); if (done) c.close(); else c.enqueue(value); } });
it("takes a file in bit by bit, and keeps nothing of one that is too large or cut off", async () => {
  const v = visitor(), part = binaryStl(boxTris(30, 20, 10)), max = env().MAX_UPLOAD_MB * 1024 * 1024;
  const send = async (from: () => AsyncGenerator<Uint8Array>) => {
    const { id, upload: to } = await startUpload(v, { filename: "part.stl", bytes: part.length, purpose: "model" });
    const r = await PUT(new Request(new URL(to.url, "http://localhost"), { method: "PUT", body: streamOf(from()), duplex: "half" } as RequestInit), { params: Promise.resolve({ id }) });
    const [row] = await db.select().from(schema.files).where(eq(schema.files.id, id));
    return { id, status: r.status, kept: await storage().size(row.storageKey) };
  };
  const good = await send(async function* () { for (let i = 0; i < part.length; i += 100) yield part.subarray(i, i + 100); });
  expect(good).toMatchObject({ status: 200, kept: part.length });
  await completeUpload(v, good.id);
  expect(await send(async function* () { const mb = new Uint8Array(1024 * 1024); for (let n = 0; n <= max; n += mb.length) yield mb; })).toMatchObject({ status: 413, kept: null });
  expect(await send(async function* () { yield part.subarray(0, 100); throw new Error("the line dropped"); })).toMatchObject({ status: 500, kept: null });
  expect((await readdir(env().STORAGE_LOCAL_DIR, { recursive: true })).filter((f) => /\.[0-9a-f-]{36}$/.test(f))).toEqual([]);
});

it("tells somebody in a long line how many files are in front of theirs, and roughly how long that takes", async () => {
  await maker("Quick", "brunswick vic");
  const v = visitor(), to = await place("brunswick vic"), { id: fileId } = await startUpload(v, { filename: "part.stl", bytes: 684, purpose: "model" });
  const [file] = await db.select().from(schema.files).where(eq(schema.files.id, fileId));
  await storage().put(file.storageKey, binaryStl(boxTris(20, 20, 10)), file.contentType);
  const slow = (n: number, minutesAgo: number, more = {}) => db.insert(schema.jobs).values(Array.from({ length: n }, () => ({ kind: "slice.run", payload: {}, runAt: new Date(Date.now() - minutesAgo * 60_000), ...more })));
  // Twelve before it. One that nobody waits for and an email are not in its way.
  await slow(12, 3);
  await slow(1, 3, { background: true });
  await slow(1, 3, { kind: "email.send" });
  await slow(10, 9, { status: "done", finishedAt: new Date(Date.now() - 60_000) });
  await completeUpload(v, fileId);
  const id = await createQuote(v, { fileId }, to);
  await slow(4, 0, { runAt: new Date(Date.now() + 60_000) });
  // Ten in five minutes, so twelve take six.
  expect(await lineOf(await getQuote(v, id))).toEqual({ ahead: 12, minutes: 6 });
  // Read, but still to be sliced, which is a new place in the line.
  await analyseFile(fileId);
  await db.update(schema.jobs).set({ status: "done", finishedAt: new Date() }).where(eq(schema.jobs.dedupeKey, `analyse:${fileId}`));
  expect((await refreshQuote(id)).status).toBe("slicing");
  expect(await lineOf(await getQuote(v, id))).toMatchObject({ ahead: 12 });
  await db.update(schema.jobs).set({ status: "running", lockedAt: new Date() }).where(like(schema.jobs.dedupeKey, "slice:%"));
  expect(await lineOf(await getQuote(v, id))).toBeNull();
});
