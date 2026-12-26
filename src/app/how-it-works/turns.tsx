import Link from "next/link";
import type { ReactNode } from "react";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { count } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { Outline } from "@/ui/empty-mat";
import { MatBand, Thing } from "@/ui/mat";
import { NameTag } from "@/ui/name-tag";

const WAYS = [
  { ask: "Only have an idea, or a broken part?", href: "/brief", go: "Get it designed", text: "Describe it and add photos. Designers who do that kind of work each send you a set price. You choose one, look over their files and approve them once they are right." },
  { ask: "Have a 3D file?", href: "/upload", go: "Upload it", text: "We check the model for faults, then run it through a slicer, the software that tells a printer what to do. That is where the printing time and the plastic in your price come from." },
  { ask: "Found a design here?", href: "/designs", go: "Browse the library", text: "Everything you can order from the library has been through that same check, and its licence lets us sell you a print." },
];

/** Three ways in. After any of them, the rest is the same. */
export const Ways = () => (
  <ul className="mt-12 grid gap-x-10 gap-y-10 md:grid-cols-3">
    {WAYS.map((w) => <li key={w.href} className="flex flex-col items-start border-t-2 border-ink pt-5"><h2 className="text-xl">{w.ask}</h2><p className="mt-2.5 mb-5 font-text text-[1.0625rem] leading-relaxed">{w.text}</p><Link href={w.href} className="btn btn-plain mt-auto">{w.go}</Link></li>)}
  </ul>
);

const WHO = { you: { name: "You", does: "Needs a part", mat: "blue" }, maker: { name: "Your maker", does: "Has a printer", mat: "rust" } } as const;
type Turn = { who: keyof typeof WHO; when: string; title: string; text: string; thing?: ReactNode };

/** One order from both sides. Each sheet lies on the side of whoever has to do something. */
export function Turns({ hoursToAnswer }: { hoursToAnswer: number }) {
  const turns: Turn[] = [
    { who: "you", when: "Before you pay", title: "You see the whole price", text: "Printing, plastic and delivery, who would make it and when to expect it. Change the plastic, the colour or how many, and the price changes with you. You do not need an account.", thing: <Outline label="Not made yet" /> },
    { who: "maker", when: `Within ${count(hoursToAnswer, "hour")}`, title: "Somebody near you takes the job", text: "We ask the nearest person whose printer, plastic and queue suit your part. If they pass or do not answer, we ask the next nearest." },
    { who: "maker", when: "By the date you were shown", title: "They print it, then post it or hand it over", text: "Your order page says when printing starts and when it is on its way, with the tracking number if there is one. If you are collecting, it gives you the address." },
    { who: "you", when: `${count(POLICY.daysToCheck, "day")} to look it over`, title: "You check it", text: "Tell us it is right, or report a problem. If you say nothing, we take it that all is well.", thing: <Thing slug="fluted-planter" name="Fluted planter" still /> },
    { who: "maker", when: "Then", title: "They are paid", text: "Not before you have had the chance to hold the thing in your hand." },
  ];
  return (
    <MatBand aria-labelledby="turns" className="pt-[calc(var(--cm)*3.8)] pb-[calc(var(--cm)*3)]">
      <h2 id="turns" className="max-w-[16ch] text-3xl">Then the two of you take turns</h2>
      <div aria-hidden className="mt-[calc(var(--cm)*1.5)] grid grid-cols-2 gap-x-3 lg:gap-x-[calc(var(--cm)*3)]">
        {(["you", "maker"] as const).map((w) => <NameTag key={w} tag={{ ...WHO[w], into: [] }} className="w-full max-w-80" />)}
      </div>
      <ol className="mt-[calc(var(--cm)*1.5)] grid gap-y-[calc(var(--cm)*1.5)]">
        {turns.map((t) => {
          const you = t.who === "you";
          return (
            <li key={t.title} className="grid gap-x-[calc(var(--cm)*3)] gap-y-2.5 lg:grid-cols-2">
              <div className={cx("lg:row-start-1 lg:pt-1.5", you ? "lg:col-start-2" : "max-lg:pl-8 lg:text-right")}>
                <p className="figures inline-block bg-mat text-xl font-extrabold tracking-tight lg:text-2xl">{t.when}</p>
                {t.thing && <div className="mt-[var(--cm)] mb-[calc(var(--cm)*1.5)] max-lg:hidden">{t.thing}</div>}
              </div>
              <div className={cx("lying relative z-10 self-start rounded-[9px] bg-paper p-1.5 text-ink lg:row-start-1", you ? "max-lg:mr-8" : "max-lg:ml-8 lg:col-start-2")} style={matStyle(WHO[t.who].mat)}>
                <p className="flex min-h-7 items-center rounded-[5px] bg-mat px-2.5 text-sm leading-tight font-bold text-paper">{WHO[t.who].name}</p>
                <div className="px-3 pt-3.5 pb-3.5 sm:px-4"><h3 className="text-xl">{t.title}</h3><p className="mt-1.5 max-w-prose font-text text-[1.0625rem] leading-relaxed">{t.text}</p></div>
              </div>
            </li>
          );
        })}
      </ol>
    </MatBand>
  );
}
