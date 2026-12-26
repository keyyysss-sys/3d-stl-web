import { sql, type SQL } from "drizzle-orm";
import { db, type Conn } from "../db";
import type { MakerHours, State } from "../delivery/calendar";
import { env } from "../env";
import type { Point } from "../geo";
import type { Rates } from "../quotes/pricing";
import { canPrint, type MaterialRule, type Need, type PrinterFacts, type Verdict } from "./eligibility";

/** Everything needed to show, price and schedule a printer. Holds no private address. */
export type Candidate = {
  printerId: string;
  printerName: string;
  modelId: string;
  modelName: string;
  usable: [number, number, number];
  limitations: string;
  makerId: string;
  makerUserId: string;
  makerSlug: string;
  makerName: string;
  /** What they are into and the colour of their mat. Shown beside their price, and never a reason to choose them. */
  into: string[];
  mat: string;
  suburb: string;
  state: State;
  postcode: string;
  distanceKm: number | null;
  ratingSum: number;
  ratingCount: number;
  openJobs: number;
  maxOpenJobs: number;
  queueHours: number;
  rates: Rates;
  colours: { name: string; hex: string }[];
  gstRegistered: boolean;
  hours: MakerHours;
  offersShipping: boolean;
  offersCollection: boolean;
  isDemo: boolean;
};

type Row = Record<string, unknown> & { support: PrinterFacts["support"]; requirement: string | null };

/** Demo makers are only ever visible when a non-production environment asks for them. */
export const demoVisible = () => env().SHOW_DEMO === "true";

const LIVE = () => sql`m.status = 'active' and m.paused_at is null and p.status = 'active' and p.verification = 'verified' ${demoVisible() ? sql`` : sql`and not m.is_demo`}`;

export type Search = {
  need: Need;
  method?: "ship" | "collect" | null;
  from?: Point | null;
  excludeMakers?: string[];
  excludeUserId?: string | null;
  printerId?: string;
  /** Only these. */
  printerIds?: string[];
  limit?: number;
  /** Skips the capacity check, for looking up a printer the customer already chose. */
  ignoreCapacity?: boolean;
};

/** When a person prices the part, its size is theirs to judge: they may print it in pieces. Only the plastic has to match. */
export const anySize = (materialId: string): Need => ({ size: [1, 1, 1], materialId, autoOrient: true });

const facts = (r: Row): PrinterFacts => ({
  usable: [Number(r.usable_x), Number(r.usable_y), Number(r.usable_z)], support: r.support, requirement: r.requirement,
  nozzleHardened: r.nozzle_hardened as boolean, hasEnclosure: r.has_enclosure as boolean, hasFiltration: r.has_filtration as boolean, stocked: r.in_stock === true,
});
const rule = (r: Row): MaterialRule => ({ needsEnclosure: r.needs_enclosure as boolean, needsFiltration: r.needs_filtration as boolean, needsHardenedNozzle: r.needs_hardened_nozzle as boolean });

const toCandidate = (r: Row): Candidate => ({
  printerId: r.printer_id as string, printerName: r.nickname as string, modelId: r.model_id as string, modelName: `${r.manufacturer} ${r.model}`,
  usable: facts(r).usable as [number, number, number], limitations: r.limitations as string,
  makerId: r.maker_id as string, makerUserId: r.user_id as string, makerSlug: r.slug as string, makerName: r.display_name as string, into: r.into as string[], mat: r.mat as string,
  suburb: r.suburb as string, state: r.state as State, postcode: r.postcode as string,
  distanceKm: r.distance === null || r.distance === undefined ? null : Number(r.distance), ratingSum: Number(r.rating_sum), ratingCount: Number(r.rating_count),
  openJobs: Number(r.open_jobs), maxOpenJobs: Number(r.max_open_jobs), queueHours: Number(r.queue_hours),
  rates: { hourlyRateCents: Number(r.hourly_rate_cents), setupFeeCents: Number(r.setup_fee_cents), minimumJobCents: Number(r.minimum_job_cents), pricePerKgCents: Number(r.price_per_kg_cents) },
  colours: r.colours as Candidate["colours"], gstRegistered: r.gst_registered as boolean,
  hours: { state: r.state as State, workdays: r.workdays as number[], cutoffHour: Number(r.cutoff_hour), handlingDays: Number(r.handling_days), dailyPrintHours: Number(r.daily_print_hours) },
  offersShipping: r.offers_shipping as boolean, offersCollection: r.offers_collection as boolean, isDemo: r.is_demo as boolean,
});

/**
 * Printers that can make the part, nearest first. The database narrows the field and works out
 * distance and workload; `canPrint` then has the final say, so there is one rule in one place.
 */
export async function findPrinters(q: Search, conn: Conn = db): Promise<Candidate[]> {
  const [x, y, z] = q.need.size;
  const where: SQL[] = [LIVE(), sql`pm.in_stock`, sql`mm.support in ('stock', 'needs_upgrade')`];
  // Beds are whole millimetres and parts are not, so say which kind of number this is.
  where.push(q.need.autoOrient ? sql`greatest(md.usable_x, md.usable_y, md.usable_z) >= ${Math.max(x, y, z)}::float8` : sql`md.usable_z >= ${z}::float8 and greatest(md.usable_x, md.usable_y) >= ${Math.max(x, y)}::float8`);
  if (q.method === "ship") where.push(sql`m.offers_shipping`);
  if (q.method === "collect") where.push(sql`m.offers_collection`);
  if (q.excludeMakers?.length) where.push(sql`m.id not in (${sql.join(q.excludeMakers.map((i) => sql`${i}::uuid`), sql`, `)})`);
  if (q.excludeUserId) where.push(sql`m.user_id <> ${q.excludeUserId}`);
  if (q.printerId) where.push(sql`p.id = ${q.printerId}`);
  if (q.printerIds) where.push(q.printerIds.length ? sql`p.id in (${sql.join(q.printerIds.map((i) => sql`${i}::uuid`), sql`, `)})` : sql`false`);
  if (!q.ignoreCapacity) where.push(sql`coalesce(w.open_jobs, 0) < m.max_open_jobs`);
  const distance = q.from ? sql`distance_km(${q.from.lat}, ${q.from.lng}, m.public_lat, m.public_lng)` : sql`null::float8`;
  const { rows } = await conn.execute<Row>(sql`
    select p.id as printer_id, p.nickname, p.model_id, p.limitations, p.nozzle_hardened, p.has_enclosure, p.has_filtration,
      p.hourly_rate_cents, p.setup_fee_cents, p.minimum_job_cents, md.manufacturer, md.model, md.usable_x, md.usable_y, md.usable_z,
      m.id as maker_id, m.user_id, m.slug, m.display_name, m.into, m.mat, m.suburb, m.state, m.postcode, m.rating_sum, m.rating_count, m.max_open_jobs, m.gst_registered,
      m.workdays, m.cutoff_hour, m.handling_days, m.daily_print_hours, m.offers_shipping, m.offers_collection, m.is_demo,
      pm.price_per_kg_cents, pm.colours, pm.in_stock, mm.support, mm.requirement, mt.needs_enclosure, mt.needs_filtration, mt.needs_hardened_nozzle,
      coalesce(w.open_jobs, 0) as open_jobs, coalesce(qh.hours, 0) as queue_hours, ${distance} as distance
    from printers p
    join makers m on m.id = p.maker_id
    join printer_models md on md.id = p.model_id
    join printer_materials pm on pm.printer_id = p.id and pm.material_id = ${q.need.materialId}
    join materials mt on mt.id = pm.material_id
    left join model_materials mm on mm.model_id = p.model_id and mm.material_id = pm.material_id
    left join lateral (select count(distinct coalesce(o.parcel_id, o.id)) as open_jobs from assignments a join orders o on o.id = a.order_id
      where a.maker_id = m.id and (a.status = 'offered' or (a.status = 'accepted' and o.status in ('accepted', 'printing')))) w on true
    left join lateral (select sum((o.price->>'printSeconds')::float8) / 3600 as hours from orders o
      where o.printer_id = p.id and o.status in ('accepted', 'printing')) qh on true
    where ${sql.join(where, sql` and `)}
    order by distance nulls last, coalesce(w.open_jobs, 0)::float8 / m.max_open_jobs, p.created_at
    limit ${(q.limit ?? 12) * 3}`);
  return rows.filter((r) => canPrint(q.need, rule(r), facts(r)).ok).slice(0, q.limit ?? 12).map(toCandidate);
}

/** Which materials somebody nearby can actually print this part in, and why the others are out. */
export async function materialAvailability(need: Omit<Need, "materialId">, method: "ship" | "collect" | null, excludeUserId: string | null, conn: Conn = db) {
  const { rows } = await conn.execute<Row>(sql`
    select mt.id as material_id, mt.needs_enclosure, mt.needs_filtration, mt.needs_hardened_nozzle, p.nozzle_hardened, p.has_enclosure, p.has_filtration,
      md.usable_x, md.usable_y, md.usable_z, pm.in_stock, mm.support, mm.requirement
    from printer_materials pm
    join printers p on p.id = pm.printer_id join makers m on m.id = p.maker_id join printer_models md on md.id = p.model_id join materials mt on mt.id = pm.material_id
    left join model_materials mm on mm.model_id = p.model_id and mm.material_id = pm.material_id
    where ${LIVE()} ${method === "ship" ? sql`and m.offers_shipping` : method === "collect" ? sql`and m.offers_collection` : sql``} ${excludeUserId ? sql`and m.user_id <> ${excludeUserId}` : sql``}`);
  const out = new Map<string, { count: number; why: string | null }>();
  for (const r of rows) {
    const id = r.material_id as string;
    const v: Verdict = canPrint({ ...need, materialId: id }, rule(r), facts(r));
    const cur = out.get(id) ?? { count: 0, why: null };
    out.set(id, v.ok ? { count: cur.count + 1, why: null } : { count: cur.count, why: cur.count ? null : v.why });
  }
  return out;
}
