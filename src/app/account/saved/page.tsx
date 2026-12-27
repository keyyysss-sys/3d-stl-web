import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { moneyShort } from "@/lib/format";
import { savedThings } from "@/server/account";
import { getViewer } from "@/server/auth/viewer";
import { DemoTag, Empty, Status } from "@/ui/bits";
import { DesignCard, PricesNote } from "@/ui/design-card";
import { CardsHold, Holding, Line } from "@/ui/hold";
import { SaveButton } from "@/ui/save-button";
import { AVAILABLE } from "@/ui/words";

export const metadata: Metadata = { title: "Saved" };

export default function Page() {
  return <Suspense fallback={<Holding><h1 className="mt-10 text-2xl">Saved</h1><div className="mt-8 border-t-2 border-ink pt-4"><Line className="w-32 text-xl" /><CardsHold n={4} className="mt-5 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6" /></div></Holding>}><Saved /></Suspense>;
}

async function Saved() {
  const { designs, designers, printers } = await savedThings(await getViewer());
  const some = designs.length + designers.length + printers.length > 0;
  return (
    <>
      <h1 className="mt-10 text-2xl">Saved</h1>
      {!some && <div className="mt-6"><Empty title="Nothing saved yet" action={{ href: "/designs", label: "Explore designs" }}>Press “Save for later” on a design, a designer or a printer and it is kept here.</Empty></div>}
      {designs.length > 0 && (
        <section className="mt-8" aria-labelledby="designs">
          <h2 id="designs" className="border-t-2 border-ink pt-4 text-xl">Designs</h2>
          <PricesNote items={designs} className="mt-1.5" />
          <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">{designs.map((d, i) => <li key={d.id} className="flex flex-col"><DesignCard d={d} className="flex-1" priority={i < 4} /><SaveButton kind="design" id={d.id} saved remove="Remove" className="mt-1 text-sm" /></li>)}</ul>
        </section>
      )}
      {designers.length > 0 && (
        <section className="mt-14" aria-labelledby="designers">
          <h2 id="designers" className="border-t-2 border-ink pt-4 text-xl">Designers</h2>
          <ul className="mt-2">
            {designers.map((d) => (
              <li key={d.id} className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-5 gap-y-3 border-b border-line py-4 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
                <span aria-hidden className="relative aspect-[4/3] overflow-hidden rounded-picture bg-bed">{d.picture && <Image src={d.picture} alt="" fill sizes="8rem" className="object-cover" />}</span>
                <div className="min-w-0"><h3 className="text-lg">{d.pausedAt ? d.name : <Link href={`/designers/${d.slug}`} className="hover:underline">{d.name}</Link>} {d.isDemo && <span className="align-middle"><DemoTag /></span>}</h3><p className="font-text text-lg leading-snug">{d.headline}</p><p className="mt-1 text-sm text-ash">{d.suburb}, {d.state}. {d.pausedAt ? "Not taking work right now." : `${AVAILABLE[d.availability]}. Projects from ${moneyShort(d.from)}.`}</p></div>
                <div className="col-start-2 flex items-center gap-6 sm:col-start-auto">{!d.pausedAt && <Link href={`/brief?ask=${d.id}`} className="btn btn-sm btn-plain">Ask for a price</Link>}<SaveButton kind="designer" id={d.id} saved remove="Remove" className="text-sm" /></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {printers.length > 0 && (
        <section className="mt-14" aria-labelledby="printers">
          <h2 id="printers" className="border-t-2 border-ink pt-4 text-xl">Printers</h2>
          <ul className="mt-2">
            {printers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 border-b border-line py-4">
                <div><h3 className="text-lg"><Link href={`/printers/${p.slug}`} className="hover:underline">{p.model}</Link> {p.paused && <span className="align-middle"><Status tone="off">Paused</Status></span>}</h3><p className="text-sm text-ash">{p.maker} in {p.suburb}, {p.state} {p.isDemo && <DemoTag />}</p></div>
                <SaveButton kind="printer" id={p.id} saved remove="Remove" className="text-sm" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
