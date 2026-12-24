import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { count, km } from "@/lib/format";
import { getPlace } from "@/server/place";
import { makers, materials, near, printerModels } from "@/server/public";
import { DemoTag, Rating } from "@/ui/bits";
import { BuildSpace } from "@/ui/build-space";
import { Filter, FilterForm } from "@/ui/filter-form";
import { MakerMap } from "@/ui/map";
import { PlaceForm } from "@/ui/place-form";
import { one, Searched } from "@/ui/searched";
import { plain } from "@/ui/words";

export const metadata: Metadata = { title: "Find a printer", description: "People and workshops around Australia who will print your part, nearest first." };

export default function Page({ searchParams }: PageProps<"/printers">) {
  return <Suspense fallback={<div className="hold h-[80vh]" />}><Directory params={searchParams} /></Suspense>;
}

async function Directory({ params }: { params: PageProps<"/printers">["searchParams"] }) {
  const p = await params, q = one(p.q), place = await getPlace(), from = near(place);
  const [mats, models, everyone] = await Promise.all([materials(), printerModels(), makers({ from, limit: 500 })]);
  const material = mats.find((m) => m.id === one(p.material)) ?? null, model = models.find((m) => m.id === one(p.model)) ?? null;
  const method = (["ship", "collect"] as const).find((m) => m === one(p.by)) ?? null;
  const list = material || model || method ? await makers({ from, materialId: material?.id, modelId: model?.id, method, limit: 500 }) : everyone;
  const having = (id: string) => everyone.filter((m) => m.printers.some((x) => x.modelId === id)).length;
  const to = (x: Record<string, string | null>) => {
    const s = new URLSearchParams(Object.entries({ material: material?.id ?? null, model: model?.id ?? null, by: method, ...x }).filter((e): e is [string, string] => !!e[1]));
    return s.size ? `/printers?${s}` : "/printers";
  };
  return (
    <>
      {q && <Searched q={q} here="printers" />}
      <section className="on-dark overflow-hidden bg-ink text-paper">
        <div className="wrap grid items-center gap-x-12 lg:grid-cols-[5fr_6fr]">
          <div className="pt-12 pb-10 lg:py-20">
            <h1 className="max-w-[12ch] text-4xl">{place ? `Printers near ${place.suburb}` : "Find a printer near you"}</h1>
            <p className="mt-5 max-w-md text-lg text-[#d9dcde]">{everyone.length ? `${count(everyone.length, "maker")} taking orders. When you price something, the nearest one who can make it is chosen for you, and you can switch.` : "Nobody is taking orders yet."}</p>
            <div className="mt-8 max-w-md [&_.btn-plain]:border-paper [&_label]:text-paper [&_p]:text-[#d9dcde] [&_button.link]:text-paper"><PlaceForm place={place} label={place ? "Change suburb" : "Your suburb or postcode"} /></div>
          </div>
          <MakerMap dark className="-mb-10 w-full max-w-2xl justify-self-center lg:my-6" pins={list.filter((m) => m.publicLat !== null).map((m, i) => ({ id: m.id, label: `${m.displayName}, ${m.suburb}`, lat: m.publicLat!, lng: m.publicLng!, near: !!place && i === 0 }))} you={place && { ...place, label: place.suburb }} />
        </div>
      </section>
      <div className="wrap pb-24">
        <section className="pt-12" aria-labelledby="list">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
            <h2 id="list" className="text-2xl">{list.length === everyone.length ? "Everyone taking orders" : count(list.length, "match", "matches")}</h2>
            <FilterForm action="/printers" className="grid w-full grid-cols-2 items-end gap-3 sm:flex sm:w-auto [&_label]:sm:w-52">
              {model && <input type="hidden" name="model" value={model.id} />}
              <Filter label="Material" name="material" value={material?.id ?? null} all="Any material" options={mats.map((m) => ({ value: m.id, label: m.name }))} />
              <Filter label="Delivery" name="by" value={method} all="Either way" options={[{ value: "ship", label: "Posts to you" }, { value: "collect", label: "You can collect" }]} />
              {list.length !== everyone.length && <Link href="/printers" scroll={false} className="link flex min-h-11 items-center text-sm">Clear filters</Link>}
            </FilterForm>
          </div>
          {material && <p className="prose mt-5 text-base"><b className="font-sign">{material.name}.</b> {material.goodFor} {material.watchOut}</p>}
          {list.length ? (
            <ul className="mt-7 border-t-[3px] border-ink">
              {list.map((m) => (
                <li key={m.id} className="relative grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 border-b border-line py-5 hover:bg-road md:grid-cols-[minmax(0,3fr)_minmax(0,3fr)_minmax(0,3fr)_7rem] md:items-start">
                  <div>
                    <h3 className="text-xl"><Link href={`/printers/${m.slug}`} className="after:absolute after:inset-0">{m.displayName}</Link>{m.isDemo && <span className="ml-2 align-middle"><DemoTag /></span>}</h3>
                    <p className="mt-0.5">{m.suburb}, {m.state}</p>
                    <p className="mt-1 text-sm text-ash"><Rating sum={m.ratingSum} count={m.ratingCount} /></p>
                  </div>
                  <p className="figures text-right text-xl font-extrabold tracking-tight md:order-last">{m.distanceKm === null ? "" : km(m.distanceKm).replace("About ", "")}</p>
                  <ul className="col-span-2 text-sm md:col-span-1">{m.printers.map((x) => <li key={x.id}>{x.model.manufacturer} {x.model.model}</li>)}</ul>
                  <div className="col-span-2 text-sm md:col-span-1">
                    <p>{[...new Set(m.printers.flatMap((x) => x.materials.filter((y) => y.inStock).map((y) => plain(y.name))))].join(", ")}</p>
                    <p className="mt-1 text-ash">{m.offersShipping && m.offersCollection ? "Posts, or you can collect" : m.offersShipping ? "Posts only" : "Collection only"}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-7 border-y-2 border-ink py-10"><h3 className="text-xl">Nobody matches all of that</h3><p className="mt-2 max-w-prose text-ash">Clear a filter, or upload your file anyway. If nobody can price it straight away, we ask makers to look at it by hand.</p><div className="mt-6 flex flex-wrap gap-3"><Link href="/printers" className="btn btn-plain">Clear filters</Link><Link href="/upload" className="btn btn-plain">Upload a file</Link></div></div>
          )}
        </section>
        <section className="mt-20" aria-labelledby="machines">
          <h2 id="machines" className="text-2xl">How big can it be?</h2>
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
                    <p className="mt-auto pt-2 text-sm">{on ? <Link scroll={false} href={to({ model: null })} className="link font-bold">Show all printers</Link> : n ? <Link href={`${to({ model: m.id })}#list`} className="link">{count(n, "maker")} {n === 1 ? "has" : "have"} one</Link> : <span className="text-ash">No makers yet</span>}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-8 max-w-prose text-sm text-ash">Sizes come from each manufacturer’s own documents. Where the slicer allows a little less, we use the smaller figure. <Link href="/how-it-works#printers" className="link">See the sources</Link></p>
        </section>
        <section className="mt-20 flex flex-wrap items-center justify-between gap-6 border-t-2 border-ink pt-8"><h2 className="text-xl">Own a printer that sits idle most of the week?</h2><Link href="/sell" className="btn btn-plain">Sell printing services</Link></section>
      </div>
    </>
  );
}
