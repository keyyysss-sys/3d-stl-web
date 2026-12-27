import { inArray, sql, type SQL } from "drizzle-orm";
import { POLICY } from "../../config";
import { db, schema, type Conn } from "../db";
import type { MakerHours, State } from "../delivery/calendar";
import { env } from "../env";
import type { Point } from "../geo";
import type { Rates } from "../quotes/pricing";
import { canPrint, MARGIN_MM, type MaterialRule, type Need, type PrinterFacts, type Verdict } from "./eligibility";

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
  /** The prints this is for. The places kept by their own payment page are free to them. */
  quoteIds?: string[];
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

const oneOf = (ids: string[]) => sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);

/** Jobs a maker has been asked about or is busy with. A parcel is one job. */
const BUSY = sql`(select count(distinct coalesce(o.parcel_id, o.id)) from assignments a join orders o on o.id = a.order_id
      where a.maker_id = m.id and (a.status = 'offered' or (a.status = 'accepted' and o.status in ('accepted', 'printing'))))`;

/**
 * Places kept for people on their way: at the payment page since a moment ago, or paid, with the maker not asked yet.
 * Otherwise everybody who pays at the same time is sold the same last place, and all but one of them hear afterwards that nobody can print it.
 */
const kept = (but: string[] = []) => sql`(select kp.maker_id, count(distinct coalesce(o.parcel_id, o.id)) as jobs
      from orders o join quotes kq on kq.id = o.quote_id join printers kp on kp.id = kq.printer_id
      where ((o.status = 'awaiting_payment' and o.created_at > now() - ${`${POLICY.placeKeptMinutes} minutes`}::interval)
        or (o.status = 'finding_maker' and not exists (select 1 from assignments ka where ka.order_id = o.id)))
        ${but.length ? sql`and not exists (select 1 from orders ko where ko.checkout_id = o.checkout_id and ko.quote_id in (${oneOf(but)}))` : sql``}
      group by kp.maker_id)`;

/** Whether one of these printers' makers has been sold more than they asked for. Nobody else can sell their places until this transaction ends. */
export async function oversold(tx: Conn, printerIds: string[]): Promise<boolean> {
  if (!printerIds.length) return false;
  const M = schema.makers, theirs = sql`m.id in (select maker_id from printers where id in (${oneOf(printerIds)}))`;
  await tx.select({ id: M.id }).from(M).where(inArray(M.id, tx.select({ id: schema.printers.makerId }).from(schema.printers).where(inArray(schema.printers.id, printerIds)))).orderBy(M.id).for("no key update");
  const { rows } = await tx.execute(sql`select 1 from makers m left join ${kept()} k on k.maker_id = m.id where ${theirs} and ${BUSY} + coalesce(k.jobs, 0) > m.max_open_jobs limit 1`);
  return rows.length > 0;
}

/** Printers taking work, once for every plastic they have on the shelf, with how far away and how busy they are. */
const taking = (where: SQL[], distance: SQL = sql`null::float8`, quoteIds?: string[]) => sql`
    select p.id as printer_id, p.nickname, p.model_id, p.limitations, p.nozzle_hardened, p.has_enclosure, p.has_filtration,
      p.hourly_rate_cents, p.setup_fee_cents, p.minimum_job_cents, md.manufacturer, md.model, md.usable_x, md.usable_y, md.usable_z,
      m.id as maker_id, m.user_id, m.slug, m.display_name, m.into, m.mat, m.suburb, m.state, m.postcode, m.rating_sum, m.rating_count, m.max_open_jobs, m.gst_registered,
      m.workdays, m.cutoff_hour, m.handling_days, m.daily_print_hours, m.offers_shipping, m.offers_collection, m.is_demo,
      pm.material_id, pm.price_per_kg_cents, pm.colours, pm.in_stock, mm.support, mm.requirement, mt.needs_enclosure, mt.needs_filtration, mt.needs_hardened_nozzle,
      w.open_jobs, coalesce(qh.hours, 0) as queue_hours, ${distance} as distance
    from printers p
    join makers m on m.id = p.maker_id
    join printer_models md on md.id = p.model_id
    join printer_materials pm on pm.printer_id = p.id
    join materials mt on mt.id = pm.material_id
    left join model_materials mm on mm.model_id = p.model_id and mm.material_id = pm.material_id
    left join ${kept(quoteIds)} k on k.maker_id = m.id
    left join lateral (select ${BUSY} + coalesce(k.jobs, 0) as open_jobs) w on true
    left join lateral (select sum((o.price->>'printSeconds')::float8) / 3600 as hours from orders o
      where o.printer_id = p.id and o.status in ('accepted', 'printing')) qh on true
    where ${sql.join([LIVE(), sql`pm.in_stock`, sql`mm.support in ('stock', 'needs_upgrade')`, ...where], sql` and `)}`;

function nearest(q: Search): SQL {
  const [x, y, z] = q.need.size;
  const where: SQL[] = [sql`pm.material_id = ${q.need.materialId}`];
  // All that `canPrint` asks, so that the nearest few are the nearest few who can do it, and not a crowd of small printers around the corner.
  // Beds are whole millimetres and parts are not, so say which kind of number this is.
  const room = (bed: SQL, part: number) => sql`${bed} - ${MARGIN_MM} >= ${part}::float8`, [short, middle, long] = [x, y, z].sort((a, b) => a - b), least = sql`least(md.usable_x, md.usable_y, md.usable_z)`, most = sql`greatest(md.usable_x, md.usable_y, md.usable_z)`;
  where.push(...(q.need.autoOrient
    ? [room(least, short), room(sql`(md.usable_x + md.usable_y + md.usable_z - ${least} - ${most})`, middle), room(most, long)]
    : [room(sql`md.usable_z`, z), room(sql`least(md.usable_x, md.usable_y)`, Math.min(x, y)), room(sql`greatest(md.usable_x, md.usable_y)`, Math.max(x, y))]));
  where.push(sql`(p.nozzle_hardened or not mt.needs_hardened_nozzle) and (p.has_enclosure or not mt.needs_enclosure) and (p.has_filtration or not mt.needs_filtration)`);
  if (q.method === "ship") where.push(sql`m.offers_shipping`);
  if (q.method === "collect") where.push(sql`m.offers_collection`);
  if (q.excludeMakers?.length) where.push(sql`m.id not in (${oneOf(q.excludeMakers)})`);
  if (q.excludeUserId) where.push(sql`m.user_id <> ${q.excludeUserId}`);
  if (q.printerId) where.push(sql`p.id = ${q.printerId}`);
  if (q.printerIds) where.push(q.printerIds.length ? sql`p.id in (${oneOf(q.printerIds)})` : sql`false`);
  if (!q.ignoreCapacity) where.push(sql`w.open_jobs < m.max_open_jobs`);
  return sql`${taking(where, q.from ? sql`distance_km(${q.from.lat}, ${q.from.lng}, m.public_lat, m.public_lng)` : undefined, q.quoteIds)}
    order by distance nulls last, w.open_jobs::float8 / m.max_open_jobs, p.created_at
    limit ${q.limit ?? 12}`;
}
const able = (q: Search, rows: Row[]) => rows.filter((r) => canPrint(q.need, rule(r), facts(r)).ok).slice(0, q.limit ?? 12).map(toCandidate);

/**
 * Printers that can make the part, nearest first. The database narrows the field and works out
 * distance and workload; `canPrint` then has the final say, so there is one rule in one place.
 */
export const findPrinters = async (q: Search, conn: Conn = db): Promise<Candidate[]> => able(q, (await conn.execute<Row>(nearest(q))).rows);

/** Several searches in one trip to the database. Each is answered as if it had been asked alone. */
export async function findPrintersEach(searches: Search[], conn: Conn = db): Promise<Candidate[][]> {
  if (!searches.length) return [];
  const { rows } = await conn.execute<Row>(sql.join(searches.map((q, n) => sql`(select ${n}::int as n, x.* from (${nearest(q)}) x)`), sql` union all `));
  return searches.map((q, n) => able(q, rows.filter((r) => r.n === n)));
}

/** Printers people already chose, each for its own part, in one query. The same rules as `findPrinters`, but a maker with enough to do still counts. */
export async function chosenPrinters(picks: (Pick<Search, "need" | "method" | "excludeUserId"> & { printerId: string })[], conn: Conn = db): Promise<(Candidate | undefined)[]> {
  if (!picks.length) return [];
  const { rows } = await conn.execute<Row>(taking([sql`p.id in (${oneOf(picks.map((k) => k.printerId))})`, sql`pm.material_id in (${sql.join(picks.map((k) => sql`${k.need.materialId}`), sql`, `)})`]));
  return picks.map((k) => {
    const [c] = able({ need: k.need }, rows.filter((r) => r.printer_id === k.printerId && r.material_id === k.need.materialId));
    return c && c.makerUserId !== k.excludeUserId && (k.method === "ship" ? c.offersShipping : k.method === "collect" ? c.offersCollection : true) ? c : undefined;
  });
}

/** Which materials somebody can actually print this part in, and why the others are out. `room` also looks whether any of them can take it now. */
export async function materialAvailability(need: Omit<Need, "materialId">, method: "ship" | "collect" | null, excludeUserId: string | null, room = false, conn: Conn = db) {
  const { rows } = await conn.execute<Row>(sql`
    select mt.id as material_id, mt.needs_enclosure, mt.needs_filtration, mt.needs_hardened_nozzle, p.nozzle_hardened, p.has_enclosure, p.has_filtration,
      md.usable_x, md.usable_y, md.usable_z, pm.in_stock, mm.support, mm.requirement, ${room ? sql`${BUSY} + coalesce(k.jobs, 0) < m.max_open_jobs` : sql`true`} as free
    from printer_materials pm
    join printers p on p.id = pm.printer_id join makers m on m.id = p.maker_id join printer_models md on md.id = p.model_id join materials mt on mt.id = pm.material_id
    left join model_materials mm on mm.model_id = p.model_id and mm.material_id = pm.material_id
    ${room ? sql`left join ${kept()} k on k.maker_id = m.id` : sql``}
    where ${LIVE()} ${method === "ship" ? sql`and m.offers_shipping` : method === "collect" ? sql`and m.offers_collection` : sql``} ${excludeUserId ? sql`and m.user_id <> ${excludeUserId}` : sql``}`);
  const out = new Map<string, { count: number; free: boolean; why: string | null }>();
  for (const r of rows) {
    const id = r.material_id as string;
    const v: Verdict = canPrint({ ...need, materialId: id }, rule(r), facts(r));
    const cur = out.get(id) ?? { count: 0, free: false, why: null };
    out.set(id, v.ok ? { count: cur.count + 1, free: cur.free || r.free === true, why: null } : { ...cur, why: cur.count ? null : v.why });
  }
  return out;
}
