import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { BRAND } from "@/config";
import { Contact, DraftNotice } from "@/ui/clauses";
import { MatBand } from "@/ui/mat";
import { NameTag } from "@/ui/name-tag";

export const metadata: Metadata = { title: "What we will not print", description: `Weapons, parts a life depends on, copied brands and hate symbols: what ${BRAND.name} makers will not print or design, and what happens if someone asks.` };

const NEVER: [string, ReactNode][] = [
  ["Guns, gun parts and the files for them", <>Frames, receivers, magazines, silencers and conversion parts included. In New South Wales it is a crime just to have a digital file for printing a gun, with up to 14 years in prison. Tasmania and South Australia have outlawed those files too. <a href="https://www.afp.gov.au/news-centre/media-release/man-charged-nsw-jctt-possessing-plans-firearms" className="link">People have been charged</a>.</>],
  ["Other weapons, and things that look like them", "Knuckledusters, blades made to hurt people, and toy or prop guns that somebody could take for the real thing."],
  ["Parts a life depends on", "Brakes and steering, climbing and lifting gear, child seats, helmets, gas fittings, anything that holds back mains electricity, implants and medical devices. Nobody here tests or certifies strength."],
  ["Tools for breaking the law", "Card skimmers, copies of keys that are not yours, fake badges and number plates, and anything else that is illegal to make, own or post."],
  ["Other people’s brands, characters and products", "Logos, film and game characters, and copies of things somebody else sells, unless you have their permission. A spare part to mend something you own is welcome."],
  ["Hate", <>Nazi symbols, the symbols of listed terrorist organisations, and anything that attacks people for who they are. <a href="https://www.ag.gov.au/crime/publications/prohibited-hate-symbols-offences" className="link">Selling goods that carry those symbols</a> is a federal crime, with narrow exceptions.</>],
  ["Anything sexual that involves a child, or looks like one", "In any form, drawn or printed. We report it to the police."],
];
const CARE: [string, ReactNode][] = [
  ["Food and drink", "Food and moisture get into the fine lines on a print and stay there. We do not call any print food safe."],
  ["Small children", "Little parts can snap off and be swallowed. Say who it is for when you message the maker."],
  ["Hot places", <>Some plastics go soft in a parked car. <Link href="/how-it-works#plastic" className="link">Compare them</Link> before you choose.</>],
  ["Carrying weight", "Prints are weaker across their layers than along them. If somebody could be hurt when it breaks, do not order it here."],
];

export default function Page() {
  return (
    <>
      <MatBand mat="black" aria-labelledby="never" className="grid items-center gap-x-[calc(var(--cm)*3)] gap-y-[calc(var(--cm)*2)] pt-[calc(var(--cm)*3)] pb-[calc(var(--cm)*3)] lg:grid-cols-[minmax(0,1fr)_calc(var(--cm)*16)]">
        <div>
          <h1 id="never" className="max-w-[12ch] text-4xl">What we will not print</h1>
          <p className="mt-6 w-fit max-w-xl bg-mat text-xl leading-relaxed">Makers can turn down any job for any reason. These they must turn down, and designers must not draw them.</p>
        </div>
        <NameTag big tag={{ does: "What everybody here says to these", name: "No.", into: [], mat: "rust" }} className="max-w-md max-lg:hidden" />
      </MatBand>
      <section aria-label="Not allowed">
        <div className="wrap py-10 md:py-14">
          <Suspense><Draft /></Suspense>
          <ul>{NEVER.map(([title, why]) => <li key={title} className="grid gap-x-14 gap-y-2 border-b border-line py-6 md:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]"><h2 className="text-xl">{title}</h2><p className="prose">{why}</p></li>)}</ul>
        </div>
      </section>
      <section className="bg-desk py-14 md:py-20" aria-labelledby="care">
        <div className="wrap">
          <h2 id="care" className="text-3xl">Allowed, but think first</h2>
          <dl className="mt-8 grid gap-x-14 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">{CARE.map(([k, v]) => <div key={k}><dt className="text-lg font-extrabold tracking-tight">{k}</dt><dd className="mt-1.5 font-text text-[1.0625rem] leading-relaxed">{v}</dd></div>)}</dl>
        </div>
      </section>
      <section className="wrap grid gap-x-14 gap-y-6 py-14 md:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] md:py-20" aria-labelledby="then">
        <h2 id="then" className="text-3xl">What happens if someone asks</h2>
        <div className="prose grid gap-4">
          <p>Makers see the model before they take a job, and designers read the brief before they quote. A maker who thinks a part should not be printed can say so, and the order stops there.</p>
          <p>A person on our team then looks at it. If the maker was right, we cancel the order, refund it, and tell the police if it looks like a crime. If the maker was wrong, the job goes on to the next one.</p>
          <p>If you see a design here that should not be, open it and choose “Report this design”.<Suspense> <Write /></Suspense></p>
        </div>
      </section>
    </>
  );
}

async function Draft() {
  await io();
  return <DraftNotice who={false} className="mb-6" />;
}

async function Write() {
  await io();
  return <>If it is in a message somebody sent you, write to <Contact />.</>;
}
