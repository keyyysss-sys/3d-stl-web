import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { count, date, duration, grams, money } from "@/lib/format";
import { env } from "@/server/env";
import { designs, materials, printerFacts, printerSources } from "@/server/public";
import { deliveryNote } from "@/ui/design-card";
import { PrinterMatrix } from "@/ui/printer-matrix";
import { StripMap } from "./strip-map";

export const metadata: Metadata = { title: "How it works", description: "From an idea, a 3D file or a ready-made design to a finished part: who makes it, what it costs, and what happens if something goes wrong." };

export default function Page() {
  return (
    <>
      <section className="wrap pt-12 pb-12 md:pt-16 md:pb-16">
        <h1 className="text-4xl">Join wherever you are up to</h1>
        <p className="prose mt-6 text-xl">This is a place for hobbyists to help each other. Some people arrive with a finished 3D file. Others have a snapped bracket and a photo of it. From there it is the same road, and you do not need to know anything about 3D printing.</p>
      </section>
      <section className="bg-road pt-14 pb-16 md:pt-20 md:pb-24" aria-label="From idea to finished part"><div className="wrap"><Suspense fallback={<div className="hold h-[80rem]" />}><Road /></Suspense></div></section>
      <section className="wrap py-16 md:py-24" aria-labelledby="cost"><Suspense fallback={<div className="hold h-96" />}><Costs /></Suspense></section>
      <section className="border-t-2 border-ink" aria-labelledby="plastic"><div className="wrap py-16 md:py-24"><Suspense fallback={<div className="hold h-96" />}><Plastics /></Suspense></div></section>
      <section className="bg-road py-16 md:py-24" aria-labelledby="wrong"><div className="wrap"><Wrong /></div></section>
      <section id="printers" className="wrap scroll-mt-6 py-16 md:py-24" aria-labelledby="which"><Suspense fallback={<div className="hold h-96" />}><Printers /></Suspense></section>
    </>
  );
}

async function Road() {
  await io();
  return <StripMap hoursToAnswer={env().MAKER_RESPONSE_HOURS} />;
}

/** Real designs at today's lowest prices. With no makers yet there is nothing honest to show, so the table goes. */
async function Costs() {
  await io();
  const priced = (await designs({ sourceId: "originals", limit: 18 })).items.filter((d) => d.from).slice(0, 5);
  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[24rem_minmax(0,1fr)]">
      <div>
        <h2 id="cost" className="text-3xl">What a print costs</h2>
        <p className="prose mt-5">Each maker sets a rate for printer time, a price for plastic and a charge for setting up. A slicer works out how long your part takes and how much plastic it uses. Put together, that is your price.</p>
        <p className="prose mt-4">Delivery is always its own line, and you see it before you pay. Order several prints from one maker and they travel in one parcel, for one delivery charge. We take our share out of the maker’s price, so there is no extra fee at the end.</p>
      </div>
      {priced.length > 0 && (
        <div>
          <table className="data figures">
            <caption className="mb-4 text-left text-sm text-ash">The lowest price for one, today, from a maker who is taking orders. {deliveryNote(priced.flatMap((d) => d.from ?? []))}</caption>
            <thead><tr><th>Design</th><th className="hidden sm:table-cell">Printing time</th><th className="hidden sm:table-cell">Plastic</th><th className="text-right!">From</th></tr></thead>
            <tbody>
              {priced.map((d) => (
                <tr key={d.id}>
                  <td className="align-middle!"><div className="flex items-center gap-4">{d.imagePath && <span className="relative block size-14 shrink-0 overflow-hidden rounded-picture" style={{ background: d.tint ?? undefined }}><Image src={d.imagePath} alt="" fill sizes="3.5rem" className="object-cover" /></span>}<div><Link href={`/designs/${d.slug}`} className="font-bold underline">{d.title}</Link><p className="mt-0.5 text-sm text-ash sm:hidden">{duration(d.from!.printSeconds)}, {grams(d.from!.grams)}</p></div></div></td>
                  <td className="hidden align-middle! whitespace-nowrap sm:table-cell">{duration(d.from!.printSeconds)}</td>
                  <td className="hidden align-middle! whitespace-nowrap sm:table-cell">{grams(d.from!.grams)}</td>
                  <td className="text-right align-middle! text-lg font-bold">{money(d.from!.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const HOTTEST = 120;
async function Plastics() {
  await io();
  const all = await materials();
  return (
    <>
      <h2 id="plastic" className="text-3xl">Which plastic?</h2>
      <p className="prose mt-4 mb-9">You can leave this alone. Every price starts on a sensible choice, and you can change it and watch the price move.</p>
      <ul className="border-t-2 border-ink">
        {all.map((m) => (
          <li key={m.id} className="grid gap-x-10 gap-y-2 border-b border-line py-5 md:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1fr)_10rem]">
            <h3 className="text-lg">{m.name}</h3>
            <p className="font-text text-[1.0625rem] leading-relaxed">{m.goodFor}</p>
            <p className="font-text text-[1.0625rem] leading-relaxed text-ash">{m.watchOut}</p>
            <div className="figures text-sm md:pt-1">
              {m.heatC ? <><p>Softens near {m.heatC} °C</p><div aria-hidden className="mt-2 h-1.5 max-w-40 bg-road"><div className="h-full bg-ink" style={{ width: `${(m.heatC / HOTTEST) * 100}%` }} /></div></> : <p className="text-ash">Softening point not given</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-3xl text-sm text-ash">Softening points are the lowest in the printer settings we price with, from OrcaSlicer 2.5.4. They are a guide: a part carrying weight can sag sooner. We do not call any print food safe.</p>
    </>
  );
}

function Wrong() {
  const asks: [string, ReactNode][] = [
    ["The maker can’t do it", "The job goes to the next nearest maker who can, and you pay no more than you already have. If everyone else would cost more, you choose: wait for a maker at your price, or get all your money back."],
    ["You change your mind", "Cancel from your order page and get everything back, postage included, any time until printing starts."],
    ["It is wrong, broken or never came", "Report it from your order page and add photos. The maker is not paid while a problem is open. A person on our team looks at it and decides what is fair, up to a full refund."],
    ["It matches the file but doesn’t fit", <>Then the file needs changing, not the print. <Link href="/brief/fix" className="link">A designer can fix it</Link> from a few measurements.</>],
    ["The date slips", "Dates come from the maker’s queue, their working days, public holidays and the carrier’s own times. They are our best estimate, not a guarantee, and your order page always has the current one."],
    ["Your rights", <>Nothing here takes away the rights you have under the Australian Consumer Law. <a href="https://www.accc.gov.au/consumers/problem-with-a-product-or-service-you-bought/repair-replace-refund-cancel" className="link">The ACCC explains them</a>.</>],
  ];
  return (
    <>
      <h2 id="wrong" className="text-3xl">When something goes wrong</h2>
      <dl className="mt-9 grid gap-x-14 gap-y-9 md:grid-cols-2 lg:grid-cols-3">{asks.map(([q, a]) => <div key={q}><dt className="text-lg font-extrabold tracking-tight">{q}</dt><dd className="mt-1.5 max-w-prose font-text text-[1.0625rem] leading-relaxed">{a}</dd></div>)}</dl>
    </>
  );
}

const FIELD: Record<string, string> = { build_volume: "Build space", temperatures: "Temperatures", bed_temperature: "Bed temperature", materials: "Plastics", filtration: "Filter", enclosure: "Cabinet", nozzle: "Nozzle", comparison: "Cabinet and filter", print_volume_limits: "Build space limits" };
const FROM: Record<string, string> = { manufacturer_spec: "Manufacturer’s specification", manufacturer_store: "Manufacturer’s shop", manufacturer_support: "Manufacturer’s help pages", slicer_profile: "Slicer settings" };

async function Printers() {
  await io();
  const [models, sourced] = await Promise.all([printerFacts(), printerSources()]);
  return (
    <>
      <h2 id="which" className="text-3xl">Printers we can use, and how we know</h2>
      <p className="prose mt-4 mb-9">We match your part to a printer that can really make it, so what we hold about each one has to be right. Every figure comes from the manufacturer or the slicer. Where two sources disagree, we go with the more cautious one.</p>
      <PrinterMatrix models={models} />
      <h3 className="mt-14 mb-4 text-xl">Where each fact came from</h3>
      <div className="border-t-2 border-ink">
        {sourced.map((m) => {
          const split = m.facts.some((x) => x.conflicts);
          return (
            <details key={m.id} className="group border-b border-line">
              <summary className="flex flex-wrap items-baseline gap-x-5 gap-y-1 py-4 hover:underline"><span aria-hidden className="w-4 text-xl leading-none font-bold group-open:hidden">+</span><span aria-hidden className="hidden w-4 text-xl leading-none font-bold group-open:inline">−</span><span className="text-lg font-bold">{m.name}</span><span className="text-sm text-ash">{count(m.facts.length, "fact")}{split && ", some sources disagree"}</span></summary>
              <dl className="grid gap-y-4 pb-7 pl-9">
                {m.facts.map((x) => (
                  <div key={x.id} className="grid gap-x-8 gap-y-0.5 text-sm md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)]">
                    <dt className="font-bold">{FIELD[x.field] ?? x.field}</dt>
                    <dd>{x.value}{x.note && <span className="block text-ash">{x.note}</span>}</dd>
                    <dd className="text-ash"><a href={x.url} className="link text-ink">{FROM[x.from] ?? x.from}</a>, checked {date(`${x.checkedOn}T00:00:00Z`)}{x.conflicts && ". Another source disagrees"}</dd>
                  </div>
                ))}
              </dl>
            </details>
          );
        })}
      </div>
      <p className="mt-10 text-sm">Have one of these? <Link href="/sell" className="link">See what a job would earn you</Link></p>
    </>
  );
}
