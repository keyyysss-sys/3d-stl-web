import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { HOBBIES, type Hobby } from "../lib/hobbies";
import { fromPrices, workedExamples, type FromPrice } from "./catalogue/prices";
import { categoryCounts, getListing, listDesigns, type Listing } from "./catalogue/service";
import { db, schema } from "./db";
import type { State } from "./delivery/calendar";
import { demoVisible } from "./matching/query";
import { modelChoices } from "./orders/maker-view";
import { designerTakesWork, listDesigners } from "./people/designers";
import { listMakers, makerTakesWork, PUBLIC_MAKER, printersOf, whoPrints } from "./people/makers";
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

/** Every public page about a real listing, for search engines. Demo listings stay out. */
export async function listedPages() {
  "use cache";
  cacheLife("hours");
  cacheTag("designs", "makers", "designers");
  const { designs: D, makers: M, designers: G } = schema;
  const [ds, ms, gs] = await Promise.all([
    db.select({ slug: D.slug, at: D.updatedAt }).from(D).where(eq(D.status, "published")),
    db.select({ slug: M.slug, at: M.updatedAt }).from(M).where(and(eq(M.status, "active"), eq(M.isDemo, false))),
    db.select({ slug: G.slug, at: G.updatedAt }).from(G).where(and(eq(G.status, "active"), eq(G.isDemo, false))),
  ]);
  return [...ds.map((x) => ({ path: `/designs/${x.slug}`, at: x.at })), ...ms.map((x) => ({ path: `/printers/${x.slug}`, at: x.at })), ...gs.map((x) => ({ path: `/designers/${x.slug}`, at: x.at }))];
}

/** Where designs come from, and what each place allows. */
export async function sources() {
  "use cache";
  cacheLife("hours");
  const S = schema.designSources;
  return db.select({ id: S.id, name: S.name, kind: S.kind, homepage: S.homepage, termsUrl: S.termsUrl, permission: S.permission }).from(S).orderBy(sql`${S.kind} = 'link_only'`, S.name);
}

/** Every fact behind a printer's entry, with the page it came from. */
export async function printerSources() {
  "use cache";
  cacheLife("hours");
  const F = schema.printerModelFacts, M = schema.printerModels;
  const rows = await db.select({ id: F.id, modelId: M.id, model: sql<string>`${M.manufacturer} || ' ' || ${M.model}`, limitations: M.limitations, field: F.field, value: F.value, from: F.sourceType, url: F.sourceUrl, checkedOn: F.checkedOn, note: F.note, conflicts: F.conflicts })
    .from(F).innerJoin(M, eq(M.id, F.modelId)).orderBy(M.manufacturer, M.model, F.field, F.sourceType);
  return [...Map.groupBy(rows, (x) => x.modelId).values()].map((facts) => ({ id: facts[0].modelId, name: facts[0].model, limitations: facts[0].limitations, facts }));
}

/** What each printer model can take, from the manufacturers' own documents. */
export async function printerFacts() {
  "use cache";
  cacheLife("hours");
  return modelChoices();
}

/** The point is rounded, so neighbours share a cached answer. */
export async function makers(f: { from: { lat: number; lng: number } | null; materialId?: string | null; modelId?: string | null; method?: "ship" | "collect" | null; state?: State | null; into?: string | null; limit?: number }) {
  "use cache";
  cacheLife("minutes");
  cacheTag("makers");
  return listMakers({ ...f, includeDemo: demoVisible() });
}
/** A new site has nobody who prints yet, and says so instead of talking as if it had. */
export async function anybody() {
  "use cache";
  cacheLife("minutes");
  cacheTag("makers");
  return whoPrints(demoVisible());
}
export const near = (p: { lat: number; lng: number } | null) => p && { lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 };

/** Finished orders, and how many different people they were for. */
const HELPED = { n: sql<number>`count(*)::int`, people: sql<number>`count(distinct lower(${schema.orders.email}))::int` };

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
    db.select(HELPED).from(schema.orders).where(and(eq(schema.orders.makerId, m.id), eq(schema.orders.status, "completed"))),
  ]);
  return { ...m, printers, reviews, rates, finished: done.n, helped: done.people };
}

export async function designers(f: { specialisationId?: string | null; state?: State | null; into?: string | null; limit?: number }) {
  "use cache";
  cacheLife("minutes");
  cacheTag("designers");
  return listDesigners({ ...f, includeDemo: demoVisible() });
}
export async function designer(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag("designers");
  const [d] = await listDesigners({ slug, includeDemo: demoVisible() });
  if (!d) return null;
  const [reviews, [done]] = await Promise.all([reviewsFor({ designerId: d.id }), db.select(HELPED).from(schema.orders).where(and(eq(schema.orders.designerId, d.id), eq(schema.orders.status, "completed")))]);
  return { ...d, reviews, finished: done.n, helped: done.people };
}

/** What there is for each hobby: designs, makers and designers. A hobby with nothing in it is never linked to. */
export async function hobbies(): Promise<(Hobby & { designs: number; makers: number; designers: number })[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("designs", "makers", "designers");
  const { designs: D, makers: M, designers: G } = schema;
  const each = async (T: typeof D | typeof M | typeof G, where?: SQL) => {
    const id = sql<string>`unnest(${T.into})`, rows = await db.select({ id, n: sql<number>`count(distinct ${T.id})::int` }).from(T).where(where).groupBy(id);
    return (h: string) => rows.find((r) => r.id === h)?.n ?? 0;
  };
  const [ds, ms, gs] = await Promise.all([each(D, eq(D.status, "published")), each(M, makerTakesWork(demoVisible())), each(G, designerTakesWork(demoVisible()))]);
  return HOBBIES.map((h) => ({ ...h, designs: ds(h.id), makers: ms(h.id), designers: gs(h.id) })).filter((h) => h.designs + h.makers + h.designers > 0);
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
