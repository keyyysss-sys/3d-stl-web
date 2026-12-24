import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";
import { fromPrices, workedExamples, type FromPrice } from "./catalogue/prices";
import { categoryCounts, getListing, listDesigns, type Listing } from "./catalogue/service";
import { db, schema } from "./db";
import type { State } from "./delivery/calendar";
import { demoVisible } from "./matching/query";
import { modelChoices } from "./orders/maker-view";
import { listDesigners } from "./people/designers";
import { listMakers, PUBLIC_MAKER, printersOf } from "./people/makers";
import { reviewsFor } from "./reviews/service";

/** Pages everyone sees the same are read from here and kept for a minute, so a busy day does not reach the database. */
export type Priced = Listing & { from: FromPrice | null };

export async function designs(f: Parameters<typeof listDesigns>[0]): Promise<{ items: Priced[]; total: number }> {
  "use cache";
  cacheLife("minutes");
  cacheTag("designs");
  const { items, total } = await listDesigns(f);
  const prices = await fromPrices(items.filter((i) => i.allowsPaidPrinting).map((i) => i.id));
  return { total, items: items.map((i) => ({ ...i, from: prices[i.id] ?? null })) };
}

export async function design(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag("designs");
  const d = await getListing(slug);
  if (!d) return null;
  const [prices, [a], [file]] = await Promise.all([
    d.allowsPaidPrinting ? fromPrices([d.id]) : ({} as Record<string, FromPrice>),
    d.modelFileId ? db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, d.modelFileId)) : [],
    d.modelFileId ? db.select({ from: schema.files.resizedFrom }).from(schema.files).where(eq(schema.files.id, d.modelFileId)) : [],
  ]);
  const [material] = d.defaultMaterialId ? await db.select().from(schema.materials).where(eq(schema.materials.id, d.defaultMaterialId)) : [];
  return { ...d, resized: !!file?.from, from: prices[d.id] ?? null, material: material ?? null, part: a?.status === "ready" ? { size: [a.sizeX!, a.sizeY!, a.sizeZ!] as [number, number, number], volumeCm3: (a.volumeMm3 ?? 0) / 1000, meshId: d.licenceId === "authorised" ? null : a.meshFileId, pieces: a.shells ?? 1 } : null };
}

export async function categories() {
  "use cache";
  cacheLife("minutes");
  cacheTag("designs");
  return categoryCounts();
}

export async function materials() {
  "use cache";
  cacheLife("hours");
  return db.select().from(schema.materials).orderBy(schema.materials.position);
}
export async function licences() {
  "use cache";
  cacheLife("hours");
  return db.select().from(schema.licences).orderBy(schema.licences.id);
}
export async function specialisations() {
  "use cache";
  cacheLife("hours");
  return db.select().from(schema.specialisations).orderBy(schema.specialisations.position);
}
export async function printerModels() {
  "use cache";
  cacheLife("hours");
  return db.select().from(schema.printerModels).orderBy(schema.printerModels.manufacturer, schema.printerModels.model);
}

/** What each printer model can take, from the manufacturers' own documents. */
export async function printerFacts() {
  "use cache";
  cacheLife("hours");
  return modelChoices();
}

/** The point is rounded, so neighbours share a cached answer. */
export async function makers(f: { from: { lat: number; lng: number } | null; materialId?: string | null; modelId?: string | null; method?: "ship" | "collect" | null; state?: State | null; limit?: number }) {
  "use cache";
  cacheLife("minutes");
  cacheTag("makers");
  return listMakers({ ...f, includeDemo: demoVisible() });
}
export const near = (p: { lat: number; lng: number } | null) => p && { lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 };

export async function maker(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag("makers");
  const M = schema.makers;
  const [m] = await db.select(PUBLIC_MAKER).from(M).where(and(eq(M.slug, slug), eq(M.status, "active"), demoVisible() ? undefined : eq(M.isDemo, false)));
  if (!m) return null;
  const [printers, reviews, rates, [done]] = await Promise.all([
    printersOf([m.id], true), reviewsFor({ makerId: m.id }),
    db.select({ label: schema.makerShippingRates.label, priceCents: schema.makerShippingRates.priceCents, min: schema.makerShippingRates.transitDaysMin, max: schema.makerShippingRates.transitDaysMax, maxGrams: schema.makerShippingRates.maxGrams, sameStateOnly: schema.makerShippingRates.sameStateOnly }).from(schema.makerShippingRates).where(and(eq(schema.makerShippingRates.makerId, m.id), eq(schema.makerShippingRates.active, true))).orderBy(schema.makerShippingRates.priceCents),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(and(eq(schema.orders.makerId, m.id), eq(schema.orders.status, "completed"))),
  ]);
  return { ...m, printers, reviews, rates, finished: done.n };
}

export async function designers(f: { specialisationId?: string | null; state?: State | null; limit?: number }) {
  "use cache";
  cacheLife("minutes");
  cacheTag("designers");
  return listDesigners({ ...f, includeDemo: demoVisible() });
}
export async function designer(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag("designers");
  const d = (await listDesigners({ includeDemo: demoVisible(), limit: 500 })).find((x) => x.slug === slug);
  if (!d) return null;
  const [reviews, [done]] = await Promise.all([reviewsFor({ designerId: d.id }), db.select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(and(eq(schema.orders.designerId, d.id), eq(schema.orders.status, "completed")))]);
  return { ...d, reviews, finished: done.n };
}

/** Services designers have added most recently. */
export async function newServices(limit = 6) {
  "use cache";
  cacheLife("minutes");
  cacheTag("designers");
  const S = schema.designerServices, D = schema.designers;
  return db.select({ id: S.id, title: S.title, description: S.description, pricing: S.pricing, priceCents: S.priceCents, deliveryDays: S.deliveryDays, designer: D.displayName, slug: D.slug, suburb: D.suburb, state: D.state, isDemo: D.isDemo })
    .from(S).innerJoin(D, eq(D.id, S.designerId)).where(and(eq(S.active, true), eq(D.status, "active"), sql`${D.pausedAt} is null`, demoVisible() ? undefined : eq(D.isDemo, false))).orderBy(desc(S.createdAt)).limit(limit);
}

export async function worked() {
  "use cache";
  cacheLife("hours");
  cacheTag("designs");
  return workedExamples();
}
