import { sql } from "drizzle-orm";
import { db } from "../db";
import type { State } from "../delivery/calendar";
import { parcelFor } from "../delivery/parcel";
import { makerOptions } from "../delivery/shipping";
import { demoVisible } from "../matching/query";
import { priceSliced } from "../quotes/pricing";
import { ratesFor } from "../quotes/service";
import { ensureSlice } from "../slicing/service";

export type FromPrice = {
  cents: number; grams: number; printSeconds: number; makers: number;
  /** The least the same maker charges to post one, to anybody. Null when it depends on the postcode, or they only hand over. */
  postCents: number | null;
  /** The same maker lets people collect, which is free. */
  collect: boolean;
};

const live = () => sql`m.status = 'active' and m.paused_at is null and p.status = 'active' and p.verification = 'verified' ${demoVisible() ? sql`` : sql`and not m.is_demo`}`;

/**
 * The lowest price a maker taking orders right now would charge for one, before delivery. Worked out from
 * finished slicer runs and makers' own rates, so a design nobody can print yet has no price rather than a guess.
 * It comes with that maker's cheapest postage, because a price without it has to say what it leaves out.
 */
export async function fromPrices(designIds: string[]): Promise<Record<string, FromPrice>> {
  if (!designIds.length) return {};
  const { rows } = await db.execute<Record<"id" | "maker_id" | "postcode" | "suburb", string> & { state: State; posts: boolean; collect: boolean } & Record<"grams" | "seconds" | "hourly" | "setup" | "minimum" | "per_kg" | "x" | "y" | "z", number>>(sql`
    select d.id, m.id as maker_id, m.state, m.postcode, m.suburb, m.offers_shipping as posts, m.offers_collection as collect, a.size_x as x, a.size_y as y, a.size_z as z, s.filament_grams as grams, s.print_seconds as seconds, p.hourly_rate_cents as hourly, p.setup_fee_cents as setup, p.minimum_job_cents as minimum, pm.price_per_kg_cents as per_kg
    from designs d
    join model_analyses a on a.file_id = d.model_file_id
    join files mf on mf.id = a.mesh_file_id join slices s on s.mesh_sha256 = mf.sha256 and s.status = 'done' and s.strength = d.default_strength and s.supports = d.needs_supports and not s.auto_orient
    join slicer_profiles mp on mp.id = s.machine_profile_id and mp.is_current
    join slicer_profiles pp on pp.id = s.process_profile_id and pp.is_current and pp.quality = 'standard'
    join slicer_profiles fp on fp.id = s.filament_profile_id and fp.is_current and fp.material_id = coalesce(d.default_material_id, 'pla')
    join printers p on p.model_id = mp.model_id join makers m on m.id = p.maker_id
    join printer_materials pm on pm.printer_id = p.id and pm.material_id = fp.material_id and pm.in_stock
    where ${live()} and d.id in (${sql.join(designIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  const out: Record<string, FromPrice> = {}, rates = await ratesFor([...new Set(rows.map((r) => r.maker_id))]);
  for (const [id, offers] of Map.groupBy(rows, (r) => r.id)) {
    const priced = offers.map((r) => ({
      maker: r.maker_id, grams: Number(r.grams), printSeconds: Number(r.seconds), collect: r.collect,
      // "To anybody" takes in rates for the maker's own state only.
      postCents: makerOptions(rates.get(r.maker_id) ?? [], { state: r.state, postcode: r.postcode, suburb: r.suburb, offersShipping: r.posts, offersCollection: r.collect }, parcelFor([{ size: [Number(r.x), Number(r.y), Number(r.z)], grams: Number(r.grams), copies: 1 }]), r.state)
        .reduce<number | null>((least, w) => (least === null || w.priceCents < least ? w.priceCents : least), null),
      cents: priceSliced({ grams: Number(r.grams), printSeconds: Number(r.seconds), quantity: 1, rates: { hourlyRateCents: Number(r.hourly), setupFeeCents: Number(r.setup), minimumJobCents: Number(r.minimum), pricePerKgCents: Number(r.per_kg) }, shipping: { priceCents: 0, label: "", source: "collect" }, feeBps: 0, gstRegistered: false }).itemsCents,
    }));
    const best = priced.reduce((a, b) => (b.cents < a.cents || (b.cents === a.cents && (b.postCents ?? Infinity) < (a.postCents ?? Infinity)) ? b : a));
    out[id] = { cents: best.cents, grams: best.grams, printSeconds: best.printSeconds, postCents: best.postCents, collect: best.collect, makers: new Set(priced.map((x) => x.maker)).size };
  }
  return out;
}

/** Slices published designs ahead of time for every printer model a live maker runs, so prices show at once. The homepage goes first, and customers before all of it. */
export async function sliceAhead(limit = 40): Promise<number> {
  const { rows } = await db.execute<{ mesh: string; model: string; material: string; strength: "display" | "everyday" | "strong"; supports: boolean }>(sql`
    select a.mesh_file_id as mesh, p.model_id as model, coalesce(d.default_material_id, 'pla') as material, d.default_strength as strength, d.needs_supports as supports
    from designs d join licences l on l.id = d.licence_id and l.allows_paid_printing
    join model_analyses a on a.file_id = d.model_file_id and a.status = 'ready' join files mf on mf.id = a.mesh_file_id
    join printer_materials pm on pm.material_id = coalesce(d.default_material_id, 'pla') and pm.in_stock
    join printers p on p.id = pm.printer_id join makers m on m.id = p.maker_id join printer_models md on md.id = p.model_id
    join slicer_profiles mp on mp.model_id = p.model_id and mp.kind = 'machine' and mp.is_current
    where ${live()} and d.status = 'published' and a.size_z <= md.usable_z and not exists (
      select 1 from slices s join slicer_profiles sp on sp.id = s.process_profile_id and sp.quality = 'standard' and sp.is_current join slicer_profiles sf on sf.id = s.filament_profile_id and sf.is_current and sf.material_id = coalesce(d.default_material_id, 'pla')
      where s.mesh_sha256 = mf.sha256 and s.machine_profile_id = mp.id and s.strength = d.default_strength and s.supports = d.needs_supports and not s.auto_orient)
    group by 1, 2, 3, 4, 5 order by min(d.featured_rank) nulls last, min(d.created_at) desc limit ${limit}`);
  let queued = 0;
  for (const r of rows) if (await ensureSlice(db, { meshFileId: r.mesh, modelId: r.model, materialId: r.material, quality: "standard", strength: r.strength, supports: r.supports, autoOrient: false }, { background: true })) queued++;
  return queued;
}

export type Worked = { slug: string; title: string; image: string | null; tint: string | null; runs: { modelId: string; model: string; grams: number; printSeconds: number }[] };
/** Finished slicer runs of our own designs on each printer, so people thinking of joining can try their prices on real jobs. */
export async function workedExamples(limit = 5): Promise<Worked[]> {
  const { rows } = await db.execute<Record<"slug" | "title" | "model_id" | "model", string> & { image: string | null; tint: string | null; grams: number; seconds: number }>(sql`
    select d.slug, d.title, d.image_path as image, d.tint, mp.model_id, md.manufacturer || ' ' || md.model as model, s.filament_grams as grams, s.print_seconds as seconds
    from designs d join model_analyses a on a.file_id = d.model_file_id
    join files mf on mf.id = a.mesh_file_id join slices s on s.mesh_sha256 = mf.sha256 and s.status = 'done' and s.strength = d.default_strength and s.supports = d.needs_supports and not s.auto_orient
    join slicer_profiles mp on mp.id = s.machine_profile_id and mp.is_current join printer_models md on md.id = mp.model_id
    join slicer_profiles pp on pp.id = s.process_profile_id and pp.is_current and pp.quality = 'standard'
    join slicer_profiles fp on fp.id = s.filament_profile_id and fp.is_current and fp.material_id = coalesce(d.default_material_id, 'pla')
    where d.status = 'published' and d.source_id = 'originals' order by d.featured_rank nulls last, d.title, model`);
  return [...Map.groupBy(rows, (r) => r.slug).values()].slice(0, limit).map((g) => ({ slug: g[0].slug, title: g[0].title, image: g[0].image, tint: g[0].tint, runs: g.map((r) => ({ modelId: r.model_id, model: r.model, grams: Number(r.grams), printSeconds: Number(r.seconds) })) }));
}
