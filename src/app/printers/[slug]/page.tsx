import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "@/ui/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { count, date, km, money, moneyShort } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { distanceKm } from "@/server/geo";
import { getPlace } from "@/server/place";
import { designs, maker } from "@/server/public";
import { savedAmong } from "@/server/saved";
import { Notice, Prose, Rating, Specs, Swatch } from "@/ui/bits";
import { BuildSpace } from "@/ui/build-space";
import { UploadButton } from "@/ui/drop";
import { Block, Holding, Line, LinesHold, Paper, TagHold } from "@/ui/hold";
import { cm, MatBand, Thing, topOf, type Top } from "@/ui/mat";
import { IntoLinks, NameTag } from "@/ui/name-tag";
import { Chips, coloursOf, makerTag } from "@/ui/people";
import { ReportForm } from "@/ui/report-form";
import { SaveButton } from "@/ui/save-button";

export async function generateMetadata({ params }: PageProps<"/printers/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await io();
  const m = await maker(slug);
  return m ? { title: `${m.displayName}, ${m.suburb}`, description: m.bio.slice(0, 155), robots: m.isDemo ? { index: false } : undefined } : { title: "Maker not found" };
}

export default function Page(p: PageProps<"/printers/[slug]">) {
  return <Suspense fallback={<Coming />}><Profile {...p} /></Suspense>;
}

const Coming = () => (
  <Holding>
    <MatBand className="pt-[calc(var(--cm)*0.8)] pb-[calc(var(--cm)*2)]">
      <Line className="w-36 pt-5 text-sm" />
      <div className="grid items-start gap-[calc(var(--cm)*1.5)] pt-4 xl:grid-cols-[calc(var(--cm)*19)_minmax(0,1fr)]">
        <div className="max-xl:grid max-xl:items-start max-xl:gap-x-[calc(var(--cm)*1.5)] max-xl:lg:grid-cols-2">
          <div><TagHold big /><Block className="mt-[var(--cm)] h-[calc(var(--cm)*2.1)] max-w-xs" /></div>
          <Paper className="mt-[var(--cm)] p-6 max-xl:lg:mt-0"><Line className="w-56 text-xl" /><Line n={2} className="mt-2 mb-5 text-sm" /><Block className="h-13" /><Line n={2} className="mt-3 text-sm" /></Paper>
        </div>
        <div className="ml-auto hidden size-[calc(var(--cm)*25.6)] rounded-control border-[3px] border-dashed border-print xl:block" />
      </div>
    </MatBand>
    <div className="wrap grid gap-x-16 gap-y-8 pt-12 pb-24 md:pt-16 lg:grid-cols-[minmax(0,1fr)_24rem]"><div><Line className="w-80 max-w-full text-3xl" /><Line n={4} className="prose mt-5 text-xl" /></div><LinesHold n={5} /></div>
  </Holding>
);

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function daysText(d: number[]) {
  const s = [...d].map((n) => n % 7).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (s.length === 7) return "Every day";
  const run = s.every((n, i) => i === 0 || (n + 6) % 7 === ((s[i - 1] + 6) % 7) + 1);
  return run && s.length > 2 ? `${DAYS[s[0]]} to ${DAYS[s.at(-1)!]}` : s.map((n) => DAYS[n]).join(", ");
}

type Part = { slug: string; title: string; x: number; y: number };
/** As many of our parts as fit on their bed with a finger's width between them, set out the way a slicer would. In centimetres. */
function plate(parts: { slug: string; title: string }[], wide: number, deep: number): Part[] {
  const out: Part[] = [];
  let x = 1, y = 1.2, row = 0;
  for (const { slug, title } of parts) {
    const t = topOf(slug);
    if (!t || out.length === 5) continue;
    const name = title.split(/,| for | with | that /)[0], w = Math.max(t.wide / 10, (name.length + 7) * 0.36), d = t.deep / 10;
    if (x + w > wide - 1) { x = 1; y += row + 1.7; row = 0; }
    if (x + w > wide - 1 || y + d > deep - 1.7) continue;
    out.push({ slug, title: name, x, y });
    x += w + 1.2;
    row = Math.max(row, d);
  }
  return out;
}

async function Profile({ params }: PageProps<"/printers/[slug]">) {
  const { slug } = await params;
  await io();
  const m = await maker(slug);
  if (!m) notFound();
  const [place, viewer, own] = await Promise.all([getPlace(), getViewer(), designs({ sourceId: "originals", limit: 100 })]);
  const saved = await savedAmong(viewer, "printer", m.printers.map((p) => p.id));
  const away = place && m.publicLat !== null ? distanceKm(place, { lat: m.publicLat, lng: m.publicLng! }) : null;
  const main = m.printers.toSorted((a, b) => b.model.usableX * b.model.usableY * b.model.usableZ - a.model.usableX * a.model.usableY * a.model.usableZ)[0];
  const theirs = (d: { into: string[] }) => d.into.filter((h) => m.into.includes(h)).length;
  const parts = main ? plate(own.items.toSorted((a, b) => theirs(b) - theirs(a)), main.model.usableX / 10, main.model.usableY / 10) : [];
  return (
    <>
      <MatBand mat={m.mat} className="pt-[calc(var(--cm)*0.8)] pb-[calc(var(--cm)*2)]">
        <p className="pt-5 text-sm"><Link href="/printers" className="link bg-mat py-1">Everyone who prints</Link></p>
        <div className="grid items-start gap-[calc(var(--cm)*1.5)] pt-4 xl:grid-cols-[calc(var(--cm)*19)_minmax(0,1fr)]">
          <div className="max-xl:grid max-xl:items-start max-xl:gap-x-[calc(var(--cm)*1.5)] max-xl:lg:grid-cols-2">
            <div>
              <NameTag big as="h1" tag={makerTag(m)}>{(away !== null || m.ratingCount > 0) && <p className="figures mt-2 text-sm">{away !== null && <>{km(away)} from {place!.suburb}. </>}{m.ratingCount > 0 && <Rating sum={m.ratingSum} count={m.ratingCount} />}</p>}</NameTag>
              <Chips colours={coloursOf(m.printers).slice(0, 12)} className="mt-[var(--cm)]" />
            </div>
            <div className="lying mt-[var(--cm)] rounded-picture bg-paper p-6 text-ink max-xl:lg:mt-0">
              {m.pausedAt || !main ? (
                <><h2 className="text-xl">Not taking work right now</h2><p className="mt-2 text-sm">{m.displayName} has paused new work. Someone else nearby can print it.</p><Link href="/printers" className="btn btn-plain mt-5">Find somebody else</Link></>
              ) : (
                <>
                  <h2 className="text-xl">Have {m.displayName} print it</h2>
                  <p className="mt-2 mb-5 text-sm">Upload your file and see their price, with delivery, before you decide.</p>
                  <UploadButton className="btn btn-go w-full" with={{ printerId: main.id, slug: m.slug }} idleOnly={<p className="mt-3 text-sm text-ash">STL, 3MF, OBJ or STEP. Or <Link className="link" href="/designs">pick a design</Link> and choose them on the price page.</p>}>Upload a 3D file</UploadButton>
                </>
              )}
            </div>
          </div>
          {main && (
            <figure className="relative ml-auto hidden w-fit xl:block">
              <figcaption className="absolute bottom-full left-0 mb-1.5 bg-mat pr-1 font-drawing text-sm text-print">{m.displayName}’s printer bed, {main.model.usableX} × {main.model.usableY} mm. Things can be {main.model.usableZ} mm tall.</figcaption>
              <div className="relative rounded-control border-[3px] border-dashed border-print" style={{ width: cm(main.model.usableX / 10), height: cm(main.model.usableY / 10) }}>
                <ul aria-label="Designs that fit">{parts.map((d, i) => <li key={d.slug} className="absolute" style={{ left: cm(d.x), top: cm(d.y) }}><Thing slug={d.slug as Top} name={d.title} eager={i < 2} /></li>)}</ul>
              </div>
            </figure>
          )}
        </div>
      </MatBand>
      <div className="wrap pb-24">
      <section className="grid gap-x-16 gap-y-8 pt-12 md:pt-16 lg:grid-cols-[minmax(0,1fr)_24rem]" aria-labelledby="about">
        <div>
          <h2 id="about" className="text-3xl">About {m.displayName}</h2>
          {m.isDemo && <Notice className="mt-5 max-w-xl">This maker is made up, so you can try the site before real people join.</Notice>}
          {m.bio && <Prose className="mt-5 text-xl" text={m.bio} />}
          {m.into.length > 0 && <p className="mt-5">See what there is for <IntoLinks ids={m.into} />.</p>}
        </div>
        <Specs className="self-start border-t-2 border-ink pt-1" rows={[
          ["Works", daysText(m.workdays)], ["Packs and hands over within", count(m.handlingDays, "working day")], ["Post", m.offersShipping ? (m.rates.length ? `From ${money(m.rates[0].priceCents)}` : "Yes") : "Not offered"], ["Collection", m.offersCollection ? `Free, from ${m.suburb}` : "Not offered"],
          ...(m.finished > 0 ? [["Finished here", `${count(m.finished, "order")} for ${count(m.helped, "person", "people")}`] as [string, string]] : []), ["Rating", <Rating key="r" sum={m.ratingSum} count={m.ratingCount} />],
        ]} />
      </section>

      <section className="mt-16" aria-label="Printers">
        {m.printers.map((p) => (
          <article key={p.id} className="grid items-start gap-x-12 gap-y-6 border-t-2 border-ink py-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <BuildSpace fit dims size={[p.model.usableX, p.model.usableY, p.model.usableZ]} className="mx-auto max-w-md" />
            <div>
              <h2 className="text-2xl">{p.model.manufacturer} {p.model.model}</h2>
              <p className="mt-1 text-ash">{p.model.technology === "FDM" ? "Filament printer (FDM)" : p.model.technology}. {p.hasEnclosure ? "Closed in, which helps with heat-loving materials" : "Open frame"}{p.hasFiltration && ", with filtered air"}. {p.nozzleMm} mm nozzle{p.nozzleHardened && ", hardened for carbon-filled materials"}.</p>
              {p.limitations && <p className="mt-2 text-sm"><b>Good to know.</b> {p.limitations}</p>}
              <h3 className="mt-7 text-base">Materials on the shelf</h3>
              <ul className="mt-2 border-t border-line">
                {p.materials.map((x) => (
                  <li key={x.materialId} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1.5 border-b border-line py-3 text-sm sm:grid-cols-[9rem_1fr_auto]">
                    <b>{x.name}</b>
                    <span className="col-span-2 row-start-2 flex flex-wrap gap-x-3.5 gap-y-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">{x.inStock ? x.colours.map((c) => <span key={c.name} className="inline-flex items-center gap-1.5"><Swatch hex={c.hex} />{c.name}</span>) : <span className="text-ash">Out of stock</span>}</span>
                    <span className="figures text-right">{moneyShort(Math.round(x.pricePerKgCents / 10))} per 100 g</span>
                  </li>
                ))}
              </ul>
              <p className="figures mt-4 text-sm">{money(p.hourlyRateCents)} per printing hour, plus {money(p.setupFeeCents)} to set up each job.{p.minimumJobCents > 0 && ` Smallest job ${money(p.minimumJobCents)}.`}</p>
              <SaveButton className="mt-3" kind="printer" id={p.id} saved={saved.has(p.id)} />
            </div>
          </article>
        ))}
      </section>

      {m.offersShipping && m.rates.length > 0 && (
        <section className="border-t-2 border-ink py-10" aria-labelledby="post">
          <h2 id="post" className="text-2xl">What they charge for postage</h2>
          <table className="data mt-4 max-w-3xl"><thead><tr><th>Service</th><th>Up to</th><th className="hidden sm:table-cell">In the post</th><th>Price</th></tr></thead>
            <tbody>{m.rates.map((r, i) => <tr key={i}><td>{r.label}{r.sameStateOnly && <span className="block text-ash">Within {m.state} only</span>}</td><td className="figures">{r.maxGrams >= 1000 ? `${r.maxGrams / 1000} kg` : `${r.maxGrams} g`}</td><td className="figures hidden sm:table-cell">{r.min === r.max ? count(r.min, "business day") : `${r.min} to ${r.max} business days`}</td><td className="figures font-bold">{money(r.priceCents)}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      <section className="border-t-2 border-ink py-10" aria-labelledby="reviews">
        <h2 id="reviews" className="text-2xl">Reviews</h2>
        {m.reviews.length ? (
          <ul className="mt-5 grid max-w-3xl gap-7">{m.reviews.map((r) => <li key={r.id}><p><b className="figures">{r.rating} out of 5</b> <span className="text-sm text-ash">{r.author}, {date(r.at)}, for {r.title}</span></p>{r.body && <p className="mt-1 font-text text-lg leading-snug">{r.body}</p>}<ReportForm kind="review" id={r.id} className="mt-1.5" /></li>)}</ul>
        ) : <p className="mt-3 max-w-prose text-ash">None yet. Only people who have had something printed here can leave one, so new makers start with an empty page.</p>}
      </section>
      <p className="text-sm text-ash">The place shown on maps is shifted by a few hundred metres. A maker’s street address is only given to people collecting an order they have paid for.</p>
      </div>
    </>
  );
}
