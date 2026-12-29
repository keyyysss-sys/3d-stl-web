import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { count } from "@/lib/format";
import { asTitle, HOBBIES, hobby } from "@/lib/hobbies";
import { whole } from "@/lib/typed";
import { getPlace } from "@/server/place";
import { anybody, makers, materials, near, printerModels } from "@/server/public";
import { BuildSpace } from "@/ui/build-space";
import { Filter, FilterForm } from "@/ui/filter-form";
import { Block, Holding, Line, Paper, PeopleHold } from "@/ui/hold";
import { MakerMap, pinsOf } from "@/ui/map";
import { MatBand } from "@/ui/mat";
import { MakerCard, PEOPLE } from "@/ui/people";
import { PlaceForm } from "@/ui/place-form";
import { one, Searched } from "@/ui/searched";

export const metadata: Metadata = { title: "Find a printer", description: "People around Australia with a printer at home who will print your part, nearest first." };

export default function Page({ searchParams }: PageProps<"/printers">) {
  return <Suspense fallback={<Coming />}><Directory params={searchParams} /></Suspense>;
}

const PAGE = 30, TOP = "grid items-center gap-x-[calc(var(--cm)*2)] gap-y-8 pt-[calc(var(--cm)*0.8)] lg:grid-cols-[calc(var(--cm)*21)_minmax(0,1fr)]", MAP = "mb-8 w-full max-w-2xl justify-self-center lg:my-8";
/** The map is there from the start. Only the pins are on their way. */
const Coming = () => (
  <Holding>
    <MatBand className={TOP}>
      <div className="pt-12 lg:pb-16">
        <Line n={3} className="max-w-[12ch] text-4xl" /><Line n={3} className="mt-5 max-w-md text-lg" />
        <Paper className="mt-7 max-w-md p-5"><Line className="mb-1 w-44 text-sm" /><Block className="h-13" /><Line className="mt-2 w-32 text-sm" /></Paper>
      </div>
      <MakerMap dark className={MAP} />
    </MatBand>
    <div className="wrap pt-12 pb-24 md:pt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5"><Line className="w-96 max-w-full text-3xl" /><div className="w-full md:w-[33.5rem]"><Line className="w-24 text-sm" /><Block className="mt-1.5 h-11" /></div></div>
      <PeopleHold n={6} className="mt-9" />
    </div>
  </Holding>
);

async function Directory({ params }: { params: PageProps<"/printers">["searchParams"] }) {
  const p = await params, q = one(p.q), place = await getPlace(), from = near(place);
  const [mats, models, everyone, there] = await Promise.all([materials(), printerModels(), makers({ from, limit: 500 }), anybody()]);
  const material = mats.find((m) => m.id === one(p.material)) ?? null, model = models.find((m) => m.id === one(p.model)) ?? null, into = hobby(one(p.into));
  const method = (["ship", "collect"] as const).find((m) => m === one(p.by)) ?? null, n = whole(one(p.show), PAGE, 500);
  const list = material || model || method || into ? await makers({ from, materialId: material?.id, modelId: model?.id, method, into: into?.id, limit: 500 }) : everyone;
  const having = (id: string) => everyone.filter((m) => m.printers.some((x) => x.modelId === id)).length;
  const to = (x: Record<string, string | null>) => {
    const s = new URLSearchParams(Object.entries({ material: material?.id ?? null, model: model?.id ?? null, by: method, into: into?.id ?? null, ...x }).filter((e): e is [string, string] => !!e[1]));
    return s.size ? `/printers?${s}` : "/printers";
  };
  return (
    <>
      {q && <Searched q={q} here="printers" />}
      <MatBand aria-labelledby="find" className={TOP}>
        <div className="pt-12 lg:pb-16">
          <h1 id="find" className="max-w-[12ch] text-4xl">{place ? `Who prints near ${place.suburb}?` : "Find a printer near you"}</h1>
          <p className="mt-5 w-fit max-w-md bg-mat text-lg">{everyone.length ? `${count(everyone.length, "person", "people")} with a printer ${everyone.length === 1 ? "is" : "are"} taking work. When you price something, the nearest one who can make it is chosen for you, and you can switch.` : there === "empty" ? "Nobody is taking work yet." : "Nobody is taking work right now."}</p>
          <div className="lying mt-7 max-w-md rounded-picture bg-paper p-5 text-ink"><PlaceForm place={place} label={place ? "Change suburb" : "Your suburb or postcode"} /></div>
        </div>
        <MakerMap dark className={MAP} pins={pinsOf(list, place)} you={place && { ...place, label: place.suburb }} />
      </MatBand>
      <div className="wrap pb-24">
        {!everyone.length && (
          <section className="pt-12 md:pt-16" aria-labelledby="list">
            <h2 id="list" className="text-3xl">{there === "empty" ? "The first name here could be yours" : "Everybody is having a break"}</h2>
            <p className="prose mt-4">Got a printer at home? You set your own prices, and you say yes or no to every job.</p>
            <p className="mt-6"><Link href="/sell" className="btn btn-plain">Sell printing services</Link></p>
          </section>
        )}
        {everyone.length > 0 && <section className="pt-12 md:pt-16" aria-labelledby="list">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
            <h2 id="list" className="scroll-mt-6 text-3xl">{list.length === everyone.length ? "Everyone taking work" : count(list.length, "match", "matches")}</h2>
            <FilterForm action="/printers" className="grid w-full grid-cols-2 items-end gap-3 md:flex md:w-auto [&_label]:md:w-44">
              {model && <input type="hidden" name="model" value={model.id} />}
              <Filter label="Material" name="material" value={material?.id ?? null} all="Any material" options={mats.map((m) => ({ value: m.id, label: m.name }))} />
              <Filter label="Delivery" name="by" value={method} all="Either way" options={[{ value: "ship", label: "Posts to you" }, { value: "collect", label: "You can collect" }]} />
              <Filter label="Into" name="into" value={into?.id ?? null} all="Anything" options={HOBBIES.map((h) => ({ value: h.id, label: asTitle(h) }))} />
              {list.length !== everyone.length && <Link href="/printers" scroll={false} className="link flex min-h-11 items-center text-sm">Clear filters</Link>}
            </FilterForm>
          </div>
          {material && <p className="prose mt-5 text-base"><b className="font-main">{material.name}.</b> {material.goodFor} {material.watchOut}</p>}
          {list.length ? (
            <>
              <ul className={cx(PEOPLE, "mt-9")}>{list.slice(0, n).map((m) => <li key={m.id}><MakerCard m={m} /></li>)}</ul>
              {list.length > n && <p><Link scroll={false} href={to({ show: String(n + PAGE) })} className="btn btn-plain">Show more people</Link></p>}
            </>
          ) : (
            <div className="mt-7 border-t-2 border-ink pt-8"><h3 className="text-xl">Nobody matches all of that</h3><p className="mt-2 max-w-prose text-ash">Clear a filter, or upload your file anyway. If nobody can price it straight away, we ask makers to look at it by hand.</p><div className="mt-6 flex flex-wrap gap-3"><Link href="/printers" className="btn btn-plain">Clear filters</Link><Link href="/upload" className="btn btn-plain">Upload a file</Link></div></div>
          )}
        </section>}
        <section className="mt-14 border-t-2 border-ink pt-10" aria-labelledby="machines">
          <h2 id="machines" className="text-3xl">How big can it be?</h2>
          <p className="prose mt-3">The largest single piece each printer can make, all drawn to the same scale. The cube inside is 10 cm each way. Bigger things are printed in parts and joined.</p>
          <ul className="mt-8 grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7">
            {models.map((m) => {
              const n = having(m.id), on = model?.id === m.id;
              return (
                <li key={m.id} className="flex flex-col">
                  <BuildSpace size={[m.usableX, m.usableY, m.usableZ]} />
                  <div className={cx("mt-3 flex flex-1 flex-col border-t-2 pt-2.5", n ? "border-ink" : "border-line")}>
                    <h3 className="text-base leading-tight">{m.manufacturer} {m.model}</h3>
                    <p className="figures mt-1 text-sm text-ash">{m.usableX} × {m.usableY} × {m.usableZ} mm</p>
                    <p className="mt-auto pt-2 text-sm">{on ? <Link scroll={false} href={to({ model: null })} className="link font-bold">Show all printers</Link> : n ? <Link href={`${to({ model: m.id })}#list`} className="link">{count(n, "person", "people")} {n === 1 ? "has" : "have"} one<span className="sr-only">: {m.manufacturer} {m.model}</span></Link> : <span className="text-ash">Nobody has one yet</span>}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-8 max-w-prose text-sm text-ash">Sizes come from each manufacturer’s own documents. Where the slicer allows a little less, we use the smaller figure. <Link href="/how-it-works#printers" className="link">See the sources</Link></p>
        </section>
        {everyone.length > 0 && <section className="mt-20 flex flex-wrap items-center justify-between gap-6 border-t-2 border-ink pt-8"><h2 className="text-xl">Own a printer that sits idle most of the week?</h2><Link href="/sell" className="btn btn-plain">Sell printing services</Link></section>}
      </div>
    </>
  );
}
