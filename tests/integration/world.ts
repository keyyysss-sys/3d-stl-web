import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { completeUpload, startUpload, type Purpose, type Viewer } from "@/server/files/service";
import { storage } from "@/server/storage";
import { claim, markDone, markFailed, type JobKind } from "@/server/jobs/queue";
import { buryJob, runJob } from "@/server/jobs/handlers";
import { searchPlaces } from "@/server/geo";
import { savePrinter, saveMakerProfile, saveShippingRates, type MakerProfile, type PrinterInput } from "@/server/people/makers";
import { saveDesignerProfile, type DesignerProfile } from "@/server/people/designers";
import type { Destination } from "@/server/quotes/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { signedEvent, type FakeStripe } from "./fake-stripe";

let n = 0;
export const visitor = (): Viewer => ({ userId: null, visitorId: randomUUID() });

export async function user(name: string, role: "member" | "support" | "admin" = "member") {
  const [u] = await db.insert(schema.users).values({ name, email: `${name.toLowerCase().replace(/\W+/g, ".")}.${++n}@example.test`, emailVerified: true, role }).returning();
  return u;
}

export async function place(q: string): Promise<Destination> {
  const [p] = await searchPlaces(q, 1);
  return { ...p, precision: "locality" };
}

export const POST = { label: "Tracked post", priceCents: 990, maxGrams: 3000, maxLongestMm: 600, transitDaysMin: 2, transitDaysMax: 5, sameStateOnly: false };

/** A live maker with one verified printer, made through the same code the onboarding pages use. */
export async function maker(name: string, where: string, o: { profile?: Partial<MakerProfile>; printer?: Partial<PrinterInput>; rate?: number; hourly?: number } = {}) {
  const u = await user(name);
  const p = await place(where);
  const m = await saveMakerProfile(u.id, {
    displayName: name, bio: "", addressLine1: "12 Private Street", suburb: p.suburb, state: p.state, postcode: p.postcode, dailyPrintHours: 12, maxOpenJobs: 4, handlingDays: 1, cutoffHour: 12,
    workdays: [1, 2, 3, 4, 5], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false, ...o.profile,
  });
  const { id: printerId } = await savePrinter(u.id, null, {
    modelId: "bambu-p1s", nickname: "Main", nozzleHardened: false, hasEnclosure: true, hasFiltration: true, limitations: "", hourlyRateCents: o.hourly ?? 400, setupFeeCents: 500, minimumJobCents: 0,
    materials: [{ materialId: "pla", pricePerKgCents: 4500, inStock: true, colours: [{ name: "Black", hex: "#1c1c1c" }, { name: "White", hex: "#f2f0ea" }] }, { materialId: "petg", pricePerKgCents: 5000, inStock: true, colours: [{ name: "Black", hex: "#1c1c1c" }] }], ...o.printer,
  });
  await saveShippingRates(u.id, [{ ...POST, priceCents: o.rate ?? POST.priceCents }]);
  await db.update(schema.makers).set({ status: "active" }).where(eq(schema.makers.id, m.id));
  await db.update(schema.printers).set({ verification: "verified" }).where(eq(schema.printers.id, printerId));
  return { user: u, id: m.id, printerId, name };
}

export const profileOf = (displayName: string, specialisationIds = ["replacement"]): DesignerProfile => ({ displayName, company: null, headline: "Parts that fit", bio: "", yearsExperience: 8, software: ["Fusion"], hourlyRateCents: 9000, minimumProjectCents: 5000, availability: "now", suburb: "Newtown", state: "NSW", postcode: "2042", links: [], specialisationIds });

export async function designer(name: string, specialisationIds?: string[], study?: DesignerProfile["study"]) {
  const u = await user(name);
  const d = await saveDesignerProfile(u.id, { ...profileOf(name, specialisationIds), study });
  await db.update(schema.designers).set({ status: "active" }).where(eq(schema.designers.id, d.id));
  return { user: u, id: d.id, name };
}

export async function upload(v: Viewer, data: Buffer, filename: string, purpose: Purpose = "model") {
  const { id } = await startUpload(v, { filename, bytes: data.length, purpose });
  const [row] = await db.select().from(schema.files).where(eq(schema.files.id, id));
  await storage().put(row.storageKey, data, row.contentType);
  return completeUpload(v, id);
}

/** Runs every job that is due, including the ones they queue, until nothing is left. */
export async function drain(o: { hurry?: JobKind[]; expectFailures?: boolean } = {}) {
  const ran: string[] = [];
  for (let i = 0; i < 500; i++) {
    // Offers waiting on a slice are booked a few seconds ahead. Tests do not wait.
    await db.execute(sql`update jobs set run_at = now() where status = 'queued' and (kind = 'order.offer' ${o.hurry?.length ? sql`or kind in (${sql.join(o.hurry.map((k) => sql`${k}`), sql`, `)})` : sql``})`);
    const job = await claim("test");
    if (!job) return ran;
    ran.push(job.kind);
    try {
      await runJob(job);
      await markDone(job);
    } catch (err) {
      const dead = await markFailed(job, err);
      if (dead) await buryJob(job, String(err));
      if (!o.expectFailures) throw err;
    }
  }
  throw new Error(`Jobs never settled: ${ran.slice(-20).join(", ")}`);
}

/** The customer pays: what Stripe would send us, signed. */
export async function pay(stripe: FakeStripe, checkoutId: string, o: { amount?: number } = {}) {
  const s = [...stripe.sessions.values()].filter((x) => x.checkoutId === checkoutId).at(-1)!;
  s.status = "complete";
  const ev = signedEvent("checkout.session.completed", { id: s.id, object: "checkout.session", payment_status: "paid", payment_intent: s.id.replace("cs_", "pi_"), amount_total: o.amount ?? s.amount, client_reference_id: checkoutId, customer_details: { email: s.email, name: "Sam Nguyen" }, livemode: false });
  return { ev, result: await acceptStripeEvent(ev.payload, ev.signature) };
}

/** What comes with the site. Everything else was made by a test, so a table nobody thought of is emptied too. */
const COMES_WITH_IT = ["localities", "licences", "categories", "specialisations", "materials", "printer_models", "model_materials", "printer_model_facts", "slicer_profiles", "design_sources"];
let emptying = "";

/**
 * Empties everything a test made and keeps the reference data. One statement deletes from all tables at once, so it does not matter
 * which points at which, and it takes 2 ms where a truncate takes 120: that makes new files for some fifty tables and their indexes.
 */
export async function wipe() {
  // The database refuses to delete from these two row by row, which is right.
  const { rows: [kept] } = await db.execute<{ any: boolean }>(sql`select exists (select 1 from order_events) or exists (select 1 from audit_log) as any`);
  if (kept.any) await db.execute(sql`truncate order_events, audit_log`);
  emptying ||= await db.execute<{ t: string }>(sql`select tablename as t from pg_tables where schemaname = 'public' and tablename <> all(${sql.param([...COMES_WITH_IT, "order_events", "audit_log"])}::text[])`)
    .then(({ rows }) => `with ${rows.map((r, n) => `d${n} as (delete from "${r.t}")`).join(", ")} select 1`);
  await db.execute(sql.raw(emptying));
}
