import { and, arrayContains, eq, getTableName, inArray, isNull, ne, sql } from "drizzle-orm";
import { km } from "../../lib/format";
import { uuidv7 } from "../../lib/ids";
import { db, schema, type Conn } from "../db";
import type { State } from "../delivery/calendar";
import { Refused } from "../errors";
import { distanceKm, publicPoint, suburbPoint, type Point } from "../geo";
import { lookAtWaiting, withdrawOffers } from "../orders/assign";
import { makerForUser } from "../orders/core";
import { wrongName } from "./names";

const { makers: M, printers: P, printerMaterials: PM } = schema;
export type Maker = typeof M.$inferSelect;

export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 60) || "maker";

/** A page address nobody has. Two people with one name can join at the same moment, so the second waits until `tx` has saved the first. */
export async function freeSlug(table: typeof M | typeof schema.designers | typeof schema.designs, name: string, tx: Conn): Promise<string> {
  const base = slugify(name);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`slug:${getTableName(table)}:${base.replace(/(-\d+)+$/, "")}`}))`);
  const taken = new Set((await tx.select({ slug: table.slug }).from(table).where(sql`${table.slug} = ${base} or ${table.slug} like ${`${base}-%`}`)).map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** The name on a page is what customers go by. Nobody may sound like us, and once we have checked a page we write down what it was called before. */
export async function rename(tx: Conn, userId: string, was: { displayName: string; status: Maker["status"] } | undefined, name: string): Promise<void> {
  if (was?.displayName === name) return;
  const wrong = wrongName(name);
  if (wrong) throw new Refused(wrong);
  if (was && was.status !== "draft") await tx.insert(schema.auditLog).values({ actorUserId: userId, action: "page.renamed", target: name, detail: `It was ${was.displayName}` });
}

export type MakerProfile = Pick<Maker, "displayName" | "bio" | "addressLine1" | "suburb" | "state" | "postcode" | "dailyPrintHours" | "maxOpenJobs" | "handlingDays" | "cutoffHour" | "workdays" | "offersShipping" | "offersCollection" | "collectionNotes" | "abn" | "gstRegistered"> & Partial<Pick<Maker, "into" | "mat">>;

/** Standard Australian Business Number check digit. */
export function validAbn(abn: string): boolean {
  if (!/^\d{11}$/.test(abn)) return false;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  return [...abn].reduce((s, d, i) => s + (Number(d) - (i === 0 ? 1 : 0)) * weights[i], 0) % 89 === 0;
}

/** Further than this from the suburb they named, and the device was somewhere else at the time. */
const SPOT_KM = 25;

/**
 * Saves a maker's profile. The street address is stored privately; the public only ever gets a shifted point.
 * `spot` is where their device says the printer is: null clears it, and leaving it out keeps what was there.
 */
export async function saveMakerProfile(userId: string, i: MakerProfile, spot?: Point | null): Promise<Maker> {
  if (i.abn && !validAbn(i.abn)) throw new Refused("That ABN does not look right. Please check the 11 digits.");
  if (i.gstRegistered && !i.abn) throw new Refused("Add your ABN if you are registered for GST.");
  if (!i.offersShipping && !i.offersCollection) throw new Refused("Offer postage, collection or both.");
  if (!i.workdays.length) throw new Refused("Choose at least one day you work on orders.");
  const existing = await makerForUser(db, userId);
  const middle = await suburbPoint(i);
  if (!middle) throw new Refused("We could not find that suburb and postcode together. Please check them.");
  if (spot && distanceKm(spot, middle) > SPOT_KM) throw new Refused(`Your device says you are ${km(distanceKm(spot, middle))} from ${i.suburb}. Set the spot when you are at your printer, or go back to the suburb.`);
  const stayed = existing && existing.addressLine1 === i.addressLine1 && existing.suburb === i.suburb && existing.postcode === i.postcode;
  const exact = spot ?? (spot === undefined && stayed && existing.precision === "device" ? { lat: existing.lat!, lng: existing.lng! } : null);
  const point = exact ?? middle;
  const id = existing?.id ?? uuidv7();
  const pub = publicPoint(id, point);
  const values = { ...i, lat: point.lat, lng: point.lng, precision: exact ? ("device" as const) : ("locality" as const), publicLat: pub.lat, publicLng: pub.lng };
  // The button may have been pressed twice.
  return db.transaction(async (tx) => {
    await rename(tx, userId, existing ?? undefined, i.displayName);
    return (await (existing ? tx.update(M).set(values).where(eq(M.id, id)).returning() : tx.insert(M).values({ ...values, id, userId, slug: await freeSlug(M, i.displayName, tx) }).onConflictDoUpdate({ target: M.userId, set: i }).returning()))[0];
  });
}

export type PrinterInput = Pick<typeof P.$inferInsert, "modelId" | "nickname" | "nozzleHardened" | "hasEnclosure" | "hasFiltration" | "limitations" | "hourlyRateCents" | "setupFeeCents" | "minimumJobCents"> & { materials: { materialId: string; pricePerKgCents: number; colours: { name: string; hex: string }[]; inStock: boolean }[] };

const MOST_PRINTERS = 30;

/** Adds or changes a printer. A material the manufacturer does not list for that model is refused. */
export async function savePrinter(userId: string, printerId: string | null, i: PrinterInput): Promise<{ id: string; checking: boolean }> {
  const maker = await makerForUser(db, userId);
  if (!maker) throw new Refused("Fill in your maker profile first.");
  if (!i.materials.length) throw new Refused("Add at least one material.");
  const [model] = await db.select().from(schema.printerModels).where(eq(schema.printerModels.id, i.modelId));
  if (!model) throw new Refused("Choose a printer from the list.");
  const allowed = new Map((await db.select().from(schema.modelMaterials).where(eq(schema.modelMaterials.modelId, i.modelId))).map((r) => [r.materialId, r]));
  const rules = new Map((await db.select().from(schema.materials)).map((m) => [m.id, m]));
  const hardened = !!i.nozzleHardened || model.stockNozzleHardened;
  const enclosed = model.enclosure === "enclosed" || (model.enclosure === "optional" && !!i.hasEnclosure);
  for (const m of i.materials) {
    const rule = rules.get(m.materialId), support = allowed.get(m.materialId);
    if (!rule || !support || support.support === "not_supported") throw new Refused(`${model.manufacturer} does not list ${rule?.name ?? "that material"} for the ${model.model}.`);
    if (rule.needsHardenedNozzle && !hardened) throw new Refused(`${rule.name} needs a hardened nozzle. Tick that box if you have fitted one.`);
    if (rule.needsEnclosure && !enclosed) throw new Refused(`${rule.name} needs an enclosed printer.`);
    if (rule.needsFiltration && !i.hasFiltration) throw new Refused(`${rule.name} gives off fumes. Offer it only if your printer is filtered or vented outside.`);
  }
  return db.transaction(async (tx) => {
    const { materials, ...rest } = i;
    const values = { ...rest, nozzleHardened: hardened, hasEnclosure: enclosed };
    let id = printerId, checking = true;
    if (id) {
      const [was] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.makerId, maker.id))).for("update");
      if (!was) throw new Refused("We could not find that printer.", 404);
      // Equipment decides which jobs a printer gets, so a new claim is checked like a new printer. So is one we turned down.
      const claims = was.modelId !== i.modelId || (hardened && !was.nozzleHardened) || (enclosed && !was.hasEnclosure) || (!!i.hasFiltration && !was.hasFiltration);
      checking = was.verification === "rejected" || (was.verification === "verified" && claims);
      await tx.update(P).set({ ...values, ...(checking ? { verification: "pending" as const } : {}) }).where(eq(P.id, id));
      await tx.delete(PM).where(eq(PM.printerId, id));
    } else {
      if ((await tx.$count(P, and(eq(P.makerId, maker.id), ne(P.status, "retired")))) >= MOST_PRINTERS) throw new Refused(`You have ${MOST_PRINTERS} printers here, which is the most we can list. Remove one first, or write to us.`);
      // New printers are checked by staff before customers see them.
      [{ id }] = await tx.insert(P).values({ ...values, makerId: maker.id, verification: "pending" }).returning({ id: P.id });
    }
    await tx.insert(PM).values(materials.map((m) => ({ ...m, printerId: id! })));
    await lookAtWaiting(tx);
    return { id: id!, checking };
  });
}

export type RateInput = { label: string; priceCents: number; maxGrams: number; maxLongestMm: number; transitDaysMin: number; transitDaysMax: number; sameStateOnly: boolean };
export async function saveShippingRates(userId: string, rates: RateInput[]): Promise<void> {
  const maker = await makerForUser(db, userId);
  if (!maker) throw new Refused("Fill in your maker profile first.");
  for (const r of rates) if (r.transitDaysMax < r.transitDaysMin) throw new Refused(`${r.label}: the slowest delivery cannot be faster than the quickest.`);
  await db.transaction(async (tx) => {
    const R = schema.makerShippingRates;
    // Two saves at the same moment go one after the other, or both lists would stay.
    await tx.select({ id: M.id }).from(M).where(eq(M.id, maker.id)).for("no key update");
    const had = await tx.select().from(R).where(eq(R.makerId, maker.id));
    // The same service keeps its number, whatever it costs now. A customer may have chosen it for something they have not paid for yet.
    const same = (a: RateInput, b: RateInput) => a.label === b.label && a.maxGrams === b.maxGrams && a.maxLongestMm === b.maxLongestMm && a.sameStateOnly === b.sameStateOnly;
    const now = rates.map((r) => {
      const [was] = had.splice(had.findIndex((h) => same(h, r)) >>> 0, 1);
      return { ...r, id: was?.id, makerId: maker.id };
    });
    if (had.length) await tx.delete(R).where(inArray(R.id, had.map((h) => h.id)));
    if (now.length) await tx.insert(R).values(now).onConflictDoUpdate({ target: R.id, set: { priceCents: sql`excluded.price_cents`, transitDaysMin: sql`excluded.transit_days_min`, transitDaysMax: sql`excluded.transit_days_max` } });
  });
}

export async function submitMaker(userId: string): Promise<void> {
  const maker = await makerForUser(db, userId);
  if (!maker) throw new Refused("Fill in your maker profile first.");
  if (maker.status !== "draft") return;
  const [printer] = await db.select().from(P).where(and(eq(P.makerId, maker.id), ne(P.status, "retired"))).limit(1);
  if (!printer) throw new Refused("Add at least one printer first.");
  const rates = await db.select().from(schema.makerShippingRates).where(eq(schema.makerShippingRates.makerId, maker.id));
  if (maker.offersShipping && !rates.length) throw new Refused("Add at least one postage price, or switch postage off.");
  await db.update(M).set({ status: "pending_review" }).where(eq(M.id, maker.id));
}

/** Pausing stops new work and hands back anything not yet accepted. Accepted jobs stay with the maker. */
export async function setMakerPaused(userId: string, paused: boolean): Promise<{ handedBack: number }> {
  return db.transaction(async (tx) => {
    const maker = await makerForUser(tx, userId);
    if (!maker) throw new Refused("We could not find your maker profile.", 404);
    await tx.update(M).set({ pausedAt: paused ? new Date() : null }).where(eq(M.id, maker.id));
    const handedBack = paused ? await withdrawOffers(tx, { makerId: maker.id }) : 0;
    // Either way it changes who can take a job or price a part by hand.
    await lookAtWaiting(tx);
    return { handedBack };
  });
}

export async function setPrinterStatus(userId: string, printerId: string, status: "active" | "paused" | "retired"): Promise<{ handedBack: number }> {
  return db.transaction(async (tx) => {
    const maker = await makerForUser(tx, userId);
    const [p] = maker ? await tx.update(P).set({ status }).where(and(eq(P.id, printerId), eq(P.makerId, maker.id))).returning() : [];
    if (!p) throw new Refused("We could not find that printer.", 404);
    const handedBack = status === "active" ? 0 : await withdrawOffers(tx, { printerId });
    await lookAtWaiting(tx);
    return { handedBack };
  });
}

/** Columns that are safe to show anyone. The address, exact point and postcode-level precision never leave the server. */
export const PUBLIC_MAKER = {
  id: M.id, slug: M.slug, displayName: M.displayName, bio: M.bio, into: M.into, mat: M.mat, suburb: M.suburb, state: M.state, handlingDays: M.handlingDays, workdays: M.workdays, offersShipping: M.offersShipping,
  offersCollection: M.offersCollection, ratingSum: M.ratingSum, ratingCount: M.ratingCount, isDemo: M.isDemo, pausedAt: M.pausedAt, createdAt: M.createdAt, publicLat: M.publicLat, publicLng: M.publicLng,
} as const;

export async function printersOf(makerIds: string[], onlyLive: boolean) {
  if (!makerIds.length) return [];
  const rows = await db.select({ p: P, model: schema.printerModels }).from(P).innerJoin(schema.printerModels, eq(schema.printerModels.id, P.modelId)).where(and(inArray(P.makerId, makerIds), onlyLive ? and(eq(P.status, "active"), eq(P.verification, "verified")) : ne(P.status, "retired"))).orderBy(P.createdAt);
  const mats = rows.length ? await db.select({ pm: PM, name: schema.materials.name, position: schema.materials.position }).from(PM).innerJoin(schema.materials, eq(schema.materials.id, PM.materialId)).where(inArray(PM.printerId, rows.map((r) => r.p.id))).orderBy(schema.materials.position) : [];
  return rows.map((r) => ({ ...r.p, model: r.model, materials: mats.filter((m) => m.pm.printerId === r.p.id).map((m) => ({ ...m.pm, name: m.name })) }));
}

/** Whether anybody prints here: taking work, only resting, or nobody at all yet. */
export async function whoPrints(includeDemo: boolean): Promise<"open" | "resting" | "empty"> {
  if ((await listMakers({ includeDemo, limit: 1 })).length) return "open";
  const [m] = await db.select({ id: M.id }).from(M).where(and(eq(M.status, "active"), includeDemo ? undefined : eq(M.isDemo, false))).limit(1);
  return m ? "resting" : "empty";
}

export type MakerFilter = { from?: { lat: number; lng: number } | null; materialId?: string | null; modelId?: string | null; method?: "ship" | "collect" | null; state?: State | null; /** A hobby they share. */ into?: string | null; includeDemo: boolean; limit?: number };
/** A live maker who is not resting and has a printer we have checked. `extra` says more about that printer. */
export const makerTakesWork = (includeDemo: boolean, extra = sql``) => and(eq(M.status, "active"), isNull(M.pausedAt), includeDemo ? undefined : eq(M.isDemo, false),
  sql`exists (select 1 from printers p left join printer_materials pm on pm.printer_id = p.id and pm.in_stock where p.maker_id = ${M.id} and p.status = 'active' and p.verification = 'verified' ${extra})`);

/** The public directory: live makers only, nearest first when we know where the visitor is. */
export async function listMakers(f: MakerFilter) {
  const distance = f.from ? sql<number | null>`distance_km(${f.from.lat}, ${f.from.lng}, ${M.publicLat}, ${M.publicLng})` : sql<number | null>`null::float8`;
  const rows = await db.select({ ...PUBLIC_MAKER, distanceKm: distance }).from(M).where(and(
    makerTakesWork(f.includeDemo, sql`${f.materialId ? sql`and pm.material_id = ${f.materialId}` : sql``} ${f.modelId ? sql`and p.model_id = ${f.modelId}` : sql``}`), f.method === "ship" ? eq(M.offersShipping, true) : f.method === "collect" ? eq(M.offersCollection, true) : undefined, f.state ? eq(M.state, f.state) : undefined, f.into ? arrayContains(M.into, [f.into]) : undefined,
  )).orderBy(f.from ? distance : M.createdAt).limit(f.limit ?? 40);
  const printers = await printersOf(rows.map((r) => r.id), true);
  return rows.map((r) => ({ ...r, distanceKm: r.distanceKm === null ? null : Number(r.distanceKm), printers: printers.filter((p) => p.makerId === r.id) }));
}
