import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { count, date, km, money, moneyShort } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { distanceKm } from "@/server/geo";
import { getPlace } from "@/server/place";
import { maker } from "@/server/public";
import { isSaved } from "@/server/saved";
import { DemoTag, Notice, Prose, Rating, Specs, Swatch } from "@/ui/bits";
import { BuildSpace } from "@/ui/build-space";
import { UploadButton } from "@/ui/drop";
import { ReportForm } from "@/ui/report-form";
import { SaveButton } from "@/ui/save-button";

export async function generateMetadata({ params }: PageProps<"/printers/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await io();
  const m = await maker(slug);
  return m ? { title: `${m.displayName}, ${m.suburb}`, description: m.bio.slice(0, 155), robots: m.isDemo ? { index: false } : undefined } : { title: "Maker not found" };
}

export default function Page(p: PageProps<"/printers/[slug]">) {
  return <Suspense fallback={<div className="wrap py-14"><div className="hold h-[70vh]" /></div>}><Profile {...p} /></Suspense>;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function daysText(d: number[]) {
  const s = [...d].map((n) => n % 7).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (s.length === 7) return "Every day";
  const run = s.every((n, i) => i === 0 || (n + 6) % 7 === ((s[i - 1] + 6) % 7) + 1);
  return run && s.length > 2 ? `${DAYS[s[0]]} to ${DAYS[s.at(-1)!]}` : s.map((n) => DAYS[n]).join(", ");
}

async function Profile({ params }: PageProps<"/printers/[slug]">) {
  const { slug } = await params;
  await io();
  const m = await maker(slug);
  if (!m) notFound();
  const [place, viewer] = await Promise.all([getPlace(), getViewer()]);
  const saved = await Promise.all(m.printers.map((p) => isSaved(viewer.userId, { kind: "printer", id: p.id })));
  const away = place && m.publicLat !== null ? distanceKm(place, { lat: m.publicLat, lng: m.publicLng! }) : null;
  const main = m.printers.toSorted((a, b) => b.model.usableX * b.model.usableY * b.model.usableZ - a.model.usableX * a.model.usableY * a.model.usableZ)[0];
  return (
    <div className="wrap pb-24">
      <header className="grid gap-x-14 gap-y-8 pt-10 md:pt-14 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div>
          <p className="text-lg"><Link href="/printers" className="link">All makers</Link></p>
          <h1 className="mt-3 text-4xl break-words">{m.displayName}</h1>
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xl font-extrabold tracking-tight"><span>{m.suburb}, {m.state}</span>{away !== null && <span className="figures font-normal">{km(away)} from {place!.suburb}</span>}{m.isDemo && <DemoTag />}</p>
          {m.isDemo && <Notice className="mt-6 max-w-xl">This maker is made up, so you can try the site before real people join.</Notice>}
          {m.bio && <Prose className="mt-7" text={m.bio} />}
          <p className="mt-6"><Rating sum={m.ratingSum} count={m.ratingCount} />{m.finished > 0 && <span className="text-ash">, {count(m.finished, "order")} finished here</span>}</p>
        </div>
        <div className="sign sign-flush self-start p-6 sm:p-7">
          {m.pausedAt || !main ? (
            <><h2 className="text-xl">Not taking orders right now</h2><p className="mt-2 text-sm">{m.displayName} has paused new work. Someone else nearby can print it.</p><Link href="/printers" className="btn btn-plain mt-5">Find another maker</Link></>
          ) : (
            <>
              <h2 className="text-xl">Have {m.displayName} print it</h2>
              <p className="mt-2 mb-5 text-sm">Upload your file and see their price, with delivery, before you decide.</p>
              <UploadButton className="btn btn-go w-full" with={{ printerId: main.id, slug: m.slug }} idleOnly={<p className="mt-3 text-sm text-ash">STL, 3MF, OBJ or STEP. Or <Link className="link" href="/designs">pick a design</Link> and choose them on the price page.</p>}>Upload a 3D file</UploadButton>
              <Specs className="mt-5 border-t-2 border-ink pt-1" rows={[["Works", daysText(m.workdays)], ["Packs and hands over within", count(m.handlingDays, "working day")], ["Post", m.offersShipping ? (m.rates.length ? `From ${money(m.rates[0].priceCents)}` : "Yes") : "Not offered"], ["Collection", m.offersCollection ? `Free, from ${m.suburb}` : "Not offered"]]} />
            </>
          )}
        </div>
      </header>

      <section className="mt-16" aria-label="Printers">
        {m.printers.map((p, i) => (
          <article key={p.id} className="grid items-start gap-x-12 gap-y-6 border-t-2 border-ink py-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <BuildSpace fit dims size={[p.model.usableX, p.model.usableY, p.model.usableZ]} className="mx-auto max-w-md" />
            <div>
              <h2 className="text-2xl">{p.model.manufacturer} {p.model.model}</h2>
              <p className="mt-1 text-ash">{p.hasEnclosure ? "Closed in, which helps with heat-loving materials" : "Open frame"}{p.hasFiltration && ", with filtered air"}. {p.nozzleMm} mm nozzle{p.nozzleHardened && ", hardened for carbon-filled materials"}.</p>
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
              <SaveButton className="mt-3" kind="printer" id={p.id} saved={saved[i]} />
            </div>
          </article>
        ))}
      </section>

      {m.offersShipping && m.rates.length > 0 && (
        <section className="border-t-2 border-ink py-10" aria-labelledby="post">
          <h2 id="post" className="text-xl">What they charge for postage</h2>
          <table className="data mt-4 max-w-3xl"><thead><tr><th>Service</th><th>Up to</th><th className="hidden sm:table-cell">In the post</th><th>Price</th></tr></thead>
            <tbody>{m.rates.map((r, i) => <tr key={i}><td>{r.label}{r.sameStateOnly && <span className="block text-ash">Within {m.state} only</span>}</td><td className="figures">{r.maxGrams >= 1000 ? `${r.maxGrams / 1000} kg` : `${r.maxGrams} g`}</td><td className="figures hidden sm:table-cell">{r.min === r.max ? count(r.min, "business day") : `${r.min} to ${r.max} business days`}</td><td className="figures font-bold">{money(r.priceCents)}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      <section className="border-t-2 border-ink py-10" aria-labelledby="reviews">
        <h2 id="reviews" className="text-xl">Reviews</h2>
        {m.reviews.length ? (
          <ul className="mt-5 grid max-w-3xl gap-7">{m.reviews.map((r) => <li key={r.id}><p><b className="figures">{r.rating} out of 5</b> <span className="text-sm text-ash">{r.author}, {date(r.at)}, for {r.title}</span></p>{r.body && <p className="mt-1 font-text text-lg leading-snug">{r.body}</p>}<ReportForm kind="review" id={r.id} className="mt-1.5" /></li>)}</ul>
        ) : <p className="mt-3 max-w-prose text-ash">None yet. Only people who have had something printed here can leave one, so new makers start with an empty page.</p>}
      </section>
      <p className="text-sm text-ash">The place shown on maps is shifted by a few hundred metres. A maker’s street address is only given to people collecting an order they have paid for.</p>
    </div>
  );
}
