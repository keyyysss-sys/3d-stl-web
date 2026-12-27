import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { count } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { makerForUser } from "@/server/orders/core";
import { getPlace } from "@/server/place";
import { printerFacts, worked } from "@/server/public";
import { Earn } from "@/ui/earn";
import { MatBand } from "@/ui/mat";
import { NameTag } from "@/ui/name-tag";
import { makerTag } from "@/ui/people";
import { PrinterMatrix } from "@/ui/printer-matrix";
import { Track } from "@/ui/track";
import { TryTag } from "./try-tag";

export const metadata: Metadata = { title: "Sell printing services", description: "Print for people near you. Set your own prices, choose your jobs and pause whenever you like." };

export default function Page() {
  return (
    <>
      <Track event="landing" journey="sell" />
      <Suspense fallback={<MatBand className="grid h-[69rem] items-center gap-x-[calc(var(--cm)*3)] py-[calc(var(--cm)*3)] max-lg:content-start lg:h-[44.75rem] lg:grid-cols-[minmax(0,1fr)_calc(var(--cm)*20)]"><div>{WORDS}</div></MatBand>}><Hello /></Suspense>
      <section className="bg-desk py-14 md:py-20" aria-labelledby="earn"><div className="wrap"><h2 id="earn" className="text-3xl">What would a job earn you?</h2><p className="prose mt-4 mb-9">Real print times and weights from our slicer, at whatever prices you like.</p><Suspense fallback={<div className="hold h-96" />}><Calculator /></Suspense></div></section>
      <Suspense fallback={<div className="hold h-96" />}><Rest /></Suspense>
    </>
  );
}

const WORDS = (
  <>
    <h1 id="sell" className="max-w-[10ch] text-4xl">Print for people near you</h1>
    <p className="mt-5 w-fit max-w-xl bg-mat text-lg leading-relaxed sm:text-xl">Somebody close by has a broken part or a good idea, and no printer. You have one, and you know how to use it. We bring the jobs, the prices and the payments. You choose what to take and when to stop.</p>
  </>
);
/** A tag to write on, or your own if you already have one. */
async function Hello() {
  const { userId } = await getViewer(), [m, place] = await Promise.all([userId ? makerForUser(db, userId) : undefined, getPlace()]);
  if (!m) return <TryTag place={place?.suburb ?? null}>{WORDS}</TryTag>;
  return (
    <MatBand mat={m.mat} aria-labelledby="sell" className="grid items-center gap-x-[calc(var(--cm)*3)] gap-y-[calc(var(--cm)*2)] pt-[calc(var(--cm)*3)] pb-[calc(var(--cm)*3)] lg:grid-cols-[minmax(0,1fr)_calc(var(--cm)*20)]">
      <div>{WORDS}</div>
      <div className="grid gap-[var(--cm)]"><NameTag big tag={makerTag(m)} /><Link href={m.status === "draft" ? "/sell/start" : "/maker"} className="btn btn-go w-full">{m.status === "draft" ? "Carry on setting up" : "Go to your workshop"}</Link></div>
    </MatBand>
  );
}
async function Calculator() {
  await io();
  return <Earn jobs={await worked()} feeBps={env().PLATFORM_FEE_BPS} />;
}

async function Rest() {
  await io();
  const e = env(), fee = e.PLATFORM_FEE_BPS / 100, facts = await printerFacts();
  const day: [string, ReactNode][] = [
    ["A job arrives", "It already fits your printer, your plastic and your queue. You see the part, the suburb it is going to and exactly what you will earn."],
    [`${count(e.MAKER_RESPONSE_HOURS, "hour")} to answer`, "Accept it, or pass. There is no penalty for passing. If you do not answer, it goes to the next maker."],
    ["You accept", "You get the address, a way to message the customer, the 3D file and a ready-to-print project with the settings the price came from."],
    ["You print it", "By the date the customer was given. Then post it, or hand it over if they are collecting."],
    ["You are paid", `When the customer says it is right, or ${count(POLICY.daysToCheck, "day")} after it arrives if they say nothing. Your balance goes to your bank through Stripe.`],
  ];
  const asks: [string, ReactNode][] = [
    ["Do I have to be a business?", "No. One printer at home is enough. You do need to be 18 or older, and to know your printer well enough to make a part you would be happy to get yourself."],
    ["What do you take?", `${fee}% of the printing price. We take nothing from postage, and card fees come out of our share. There is no joining or monthly fee.`],
    ["Who sees my address?", "Nobody who is just browsing. Your page shows your suburb and a map point shifted by a few hundred metres. Your street address goes only to someone who has paid for a job you accepted and is collecting it from you."],
    ["What if a print goes wrong?", "Print it again: the price covers one good part. If the customer reports a problem, your money for that job waits while the two of you sort it out. If you cannot agree, we look at the photos and decide."],
    ["Do I need an ABN?", <>That depends on whether what you do counts as a business or a hobby. <a className="link" href="https://business.gov.au">business.gov.au</a> explains the difference. You can add an ABN and GST registration to your profile at any time.</>],
    ["What will people ask me to print?", <>Household parts, brackets, planters, gifts, prototypes. Some things are <Link className="link" href="/prohibited">not allowed</Link>. You see the model before you accept, and can pass and report it if it looks wrong.</>],
    ["How do you check new makers?", "By hand. We look at your profile and each printer before customers can see them. If something needs changing, we tell you what."],
  ];
  return (
    <>
      <section className="wrap grid gap-x-16 gap-y-8 py-16 md:py-24 lg:grid-cols-[20rem_minmax(0,1fr)]" aria-labelledby="goes">
        <h2 id="goes" className="text-3xl">How a job goes</h2>
        <ol className="border-t-2 border-ink">{day.map(([when, what]) => <li key={when} className="grid gap-x-8 gap-y-1 border-b border-line py-5 sm:grid-cols-[12rem_minmax(0,1fr)]"><h3 className="text-lg">{when}</h3><p className="max-w-prose font-text text-[1.0625rem] leading-relaxed">{what}</p></li>)}</ol>
      </section>
      <section className="wrap pb-16 md:pb-24" aria-labelledby="which">
        <h2 id="which" className="text-3xl">Printers we can take today</h2>
        <p className="prose mt-4 mb-8">We only send you work your printer can really do, so we list a model once we have checked it against the manufacturer’s own documents. <Link href="/how-it-works#printers" className="link">See the sources</Link></p>
        <PrinterMatrix models={facts} />
      </section>
      <section className="border-t-2 border-ink" aria-labelledby="ask">
        <div className="wrap py-16 md:py-24">
          <h2 id="ask" className="text-3xl">Before you join</h2>
          <dl className="mt-9 grid gap-x-14 gap-y-9 md:grid-cols-2">{asks.map(([q, a]) => <div key={q}><dt className="text-lg font-extrabold tracking-tight">{q}</dt><dd className="mt-1.5 max-w-prose font-text text-[1.0625rem] leading-relaxed">{a}</dd></div>)}</dl>
          <Link href="/sell/start" className="btn btn-plain mt-12">Set up your workshop</Link>
        </div>
      </section>
    </>
  );
}
