import { readdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { and, eq, ne, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { reviewDesign } from "@/server/admin/service";
import { submitDesign } from "@/server/catalogue/service";
import { db, schema } from "@/server/db";
import { deliverEmail, sendEmail } from "@/server/email/outbox";
import { claim, enqueue, markFailed } from "@/server/jobs/queue";
import { offerOrder } from "@/server/orders/assign";
import { cancelOrder } from "@/server/orders/customer";
import { acceptOrder, declineOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { findPrinters } from "@/server/matching/query";
import { analyseFile } from "@/server/mesh/service";
import { saveDesignerProfile } from "@/server/people/designers";
import { saveMakerProfile, savePrinter } from "@/server/people/makers";
import { askStudentsAgain } from "@/server/people/students";
import { PUT } from "@/app/api/files/[id]/content/route";
import { storage } from "@/server/storage";
import { createQuote } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { binaryStl, boxTris } from "../shapes";
import { env, resetEnvForTests } from "@/server/env";
import { completeUpload, startUpload } from "@/server/files/service";
import { uuidv7 } from "@/lib/ids";
import { bought, openShop } from "./shop";
import { designer, drain, maker, place, profileOf, upload, user, visitor } from "./world";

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
  return db.insert(schema.orders).values(quotes.map((x, i) => ({ ...o, id: ids[i], code: `P-${1000 + i}`, quoteId: x.id }))).returning();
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
  const first = () => saveMakerProfile(a.id, { displayName: "Ana", bio: "", addressLine1: "1 Road", suburb: p.suburb, state: p.state, postcode: p.postcode, dailyPrintHours: 12, maxOpenJobs: 4, handlingDays: 1, cutoffHour: 12, workdays: [1], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false });
  await Promise.all([first(), first(), first()]);
  await Promise.all([1, 2, 3].map(() => saveDesignerProfile(b.id, profileOf("Ben"))));
  expect([await db.$count(schema.makers), await db.$count(schema.designers)]).toEqual([1, 1]);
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
  await db.update(schema.jobs).set({ status: "done" }).where(ne(schema.jobs.dedupeKey, "slice:catalogue"));
  const looking = [await model(21), await model(22)];
  for (const look of looking) await look();
  const J = schema.jobs, waiting = await db.select({ key: J.dedupeKey, background: J.background }).from(J).where(and(eq(J.kind, "slice.run"), eq(J.status, "queued"))).orderBy(J.background, J.runAt);
  expect(waiting.map((w) => w.background)).toEqual([false, false, ...Array(waiting.length - 2).fill(true)]);
  expect([waiting.length > 4, waiting.at(-1)!.key]).toEqual([true, "slice:catalogue"]);
  // The page asks again and again, and that changes nothing.
  for (const look of looking) await look();
  expect(await db.select({ key: J.dedupeKey, background: J.background }).from(J).where(and(eq(J.kind, "slice.run"), eq(J.status, "queued"))).orderBy(J.background, J.runAt)).toEqual(waiting);
});

it("takes a file in bit by bit, and keeps nothing of one that is too large or cut off", async () => {
  const v = visitor(), part = binaryStl(boxTris(30, 20, 10)), max = env().MAX_UPLOAD_MB * 1024 * 1024;
  const send = async (from: () => AsyncGenerator<Uint8Array>) => {
    const { id, upload: to } = await startUpload(v, { filename: "part.stl", bytes: part.length, purpose: "model" });
    const r = await PUT(new Request(new URL(to.url, "http://localhost"), { method: "PUT", body: Readable.toWeb(Readable.from(from())), duplex: "half" } as RequestInit), { params: Promise.resolve({ id }) });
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
