import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { count } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { casualWage } from "@/lib/wage";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { specialisations } from "@/server/public";
import { designerForUser } from "@/server/requests/service";
import { Specs } from "@/ui/bits";
import { GearDrawing } from "@/ui/gear-drawing";
import { MatBand } from "@/ui/mat";
import { PhotoDrawing } from "@/ui/photo-drawing";
import { Track } from "@/ui/track";
import { URGENCY } from "@/ui/words";
import { TryPrice } from "./try-price";

export const metadata: Metadata = { title: "Offer design services", description: "Draw parts and products for people who cannot. Students are listed first. Set your own prices, choose your briefs, and see your work made." };

export default function Page() {
  return (
    <>
      <Track event="landing" journey="offer" />
      <Sheet />
      <Students />
      <section className="wrap pb-16 md:pb-24" aria-labelledby="desk">
        <h2 id="desk" className="max-w-[16ch] text-3xl">They send a photo. You send a price.</h2>
        <div className="mt-10 grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <article className="mat p-4 pt-7 pl-7 sm:p-8 sm:pt-9 sm:pl-9" style={matStyle("blue")} aria-label="An example brief">
            <div className="lying rounded-picture bg-paper p-5 text-ink sm:p-7">
            <PhotoDrawing />
            <h3 className="mt-7 text-xl">Bracket with one arm snapped off</h3>
            <p className="mt-2 max-w-prose font-text text-lg leading-relaxed">It held the shelf up in our caravan until we hit a pothole. I have both pieces, and there is a ruler in the photo. The company that made it has closed.</p>
            <Specs className="mt-4" rows={[["Kind of work", "Replacement components"], ["Needed", URGENCY.week], ["Budget", "$150"]]} />
            <p className="mt-4 text-sm text-ash">We wrote this example. Real ones go only to the designers a customer picks.</p>
            </div>
          </article>
          <div className="lg:pt-6">
            <Suspense fallback={<div className="hold h-24" />}><Try /></Suspense>
            <dl className="mt-10 border-t-2 border-ink">
              {([
                ["You choose", "Quote, ask a question first, or pass. Nobody sees that you passed except the customer who asked."],
                ["They pay up front", "You start once the payment is through. You are paid when they approve your files."],
                ["You agree the limits", "Your quote says what they get, by when, and how many rounds of changes it covers."],
                ["Someone makes it", "The file they approve goes straight to a printer near them, so a good drawing ends up as a real part."],
              ] as const).map(([t, d]) => <div key={t} className="grid gap-x-8 gap-y-1 border-b border-line py-4 sm:grid-cols-[10rem_minmax(0,1fr)]"><dt className="font-extrabold tracking-tight">{t}</dt><dd className="max-w-prose font-text text-[1.0625rem] leading-relaxed">{d}</dd></div>)}
            </dl>
          </div>
        </div>
      </section>
      <section className="on-dark bg-ink py-14 text-paper md:py-20" aria-labelledby="else">
        <div className="wrap grid items-end gap-x-16 gap-y-5 md:grid-cols-2"><h2 id="else" className="max-w-[15ch] text-3xl">Already have a portfolio somewhere else?</h2><p className="prose">Link to it. Your profile can point to work on any site, and you add those links yourself. We never copy pictures or listings from other places.</p></div>
      </section>
      <Suspense fallback={<div className="hold h-96" />}><Rest /></Suspense>
    </>
  );
}

const MARK = "absolute grid place-items-center font-drawing text-xs leading-none";
const cell = "border-ink px-4 py-3 sm:px-5";

/** The first screen is a drawing sheet, and its title block is the deal. */
function Sheet() {
  const terms: [string, ReactNode][] = [
    ["Drawn by", "You"], ["Checked by", `The customer, within ${count(POLICY.designReviewDays, "day")}`],
    ["Price", "You set it"], ["Our share", <Suspense key="fee" fallback="A share of it"><Share /></Suspense>],
    ["Made by", "A printer near them"], ["Paid", "When they approve it"],
  ];
  return (
    <MatBand mat="blue" aria-labelledby="draw" className="pt-[calc(var(--cm)*1.8)] pb-[calc(var(--cm)*1.5)]">
      <div className="lying relative bg-paper text-ink md:border md:border-ink md:p-6">
        <div aria-hidden className="hidden text-ash md:block">
          {["1", "2", "3", "4", "5", "6"].map((n, i) => <span key={n}><span className={cx(MARK, "top-0 h-6 w-6")} style={{ left: `calc(${(i + 0.5) * (100 / 6)}% - 0.75rem)` }}>{n}</span>{i > 0 && <span className="absolute top-0 h-6 w-px bg-ink" style={{ left: `${i * (100 / 6)}%` }} />}</span>)}
          {["A", "B", "C"].map((n, i) => <span key={n}><span className={cx(MARK, "left-0 h-6 w-6")} style={{ top: `calc(${(i + 0.5) * (100 / 3)}% - 0.75rem)` }}>{n}</span>{i > 0 && <span className="absolute left-0 h-px w-6 bg-ink" style={{ top: `${i * (100 / 3)}%` }} />}</span>)}
        </div>
        <div className="border-[3px] border-ink lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
          <div className="flex flex-col justify-between gap-10 p-5 sm:p-8 lg:p-10">
            <div>
              <h1 id="draw" className="text-4xl leading-none">Draw what people can’t buy</h1>
              <p className="prose mt-6 text-xl">They have a broken part, a sketch or an idea, and no way to draw it. You quote, you draw, and the finished file goes to a printer near them.</p>
            </div>
            <div><Suspense fallback={<Link href="/offer-design/start" className="btn btn-go">Set up your profile</Link>}><Start /></Suspense><p className="mt-4 text-sm text-ash">Free to join. We check every new designer by hand, and <a href="#students" className="link">list students first</a>.</p></div>
          </div>
          <div className="flex min-w-0 flex-col justify-between">
            <GearDrawing className="px-4 pt-2 pb-6 sm:px-8 sm:pt-8" />
            <dl className="grid grid-cols-2 border-t-[3px] border-ink lg:border-l-[3px]">
              {terms.map(([k, v], i) => <div key={k} className={cx(cell, i % 2 === 0 && "border-r", i < 4 && "border-b")}><dt className="text-xs text-ash">{k}</dt><dd className="leading-snug font-bold">{v}</dd></div>)}
            </dl>
          </div>
        </div>
      </div>
      <p className="mt-3 w-fit bg-mat text-xs text-print">The gear is <Link href="/designs/spur-gear-24" className="link">from our library</Link>, drawn from its own dimensions in millimetres.</p>
    </MatBand>
  );
}

/** Who we want most, told what they get and what it asks of them. */
function Students() {
  const facts: [string, ReactNode][] = [
    ["Confirm it once a year", "Give us your school email, the one ending in .edu.au, and press the button in the message we send there. We never ask for a student card, and customers never see the address."],
    ["Show class projects", "You do not need past customers. Show what you drew for a course, a club or yourself, as long as you are allowed to."],
    ["Charge enough", "Type in a price and your hours, and we show what it comes to an hour beside what a casual employee has to be paid."],
    ["Pause for exams", "One button hides your page and stops new briefs until you press it again."],
    ["On a student visa?", <>The limit is 48 hours of work a fortnight while your course is in session. Ask Home Affairs how work you do for yourself counts. <a className="link" href="https://www.teqsa.gov.au/about-us/news-and-events/latest-news/student-visa-holder-work-restrictions">The university regulator explains the limit</a>.</>],
  ];
  return (
    <section id="students" className="wrap grid scroll-mt-6 gap-x-16 gap-y-9 py-20 md:py-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-labelledby="h-students">
      <div>
        <h2 id="h-students" className="max-w-[12ch] text-3xl">Still studying? You go first.</h2>
        <p className="prose mt-5">It is hard to get paid work without experience, and hard to get experience without paid work. So we list students above everybody else.</p>
        <Link href="/offer-design/start?study=1" className="btn btn-plain mt-7">Join as a student</Link>
      </div>
      <dl className="border-t-2 border-ink">{facts.map(([t, d]) => <div key={t} className="grid gap-x-8 gap-y-1 border-b border-line py-4 sm:grid-cols-[11rem_minmax(0,1fr)]"><dt className="font-extrabold tracking-tight">{t}</dt><dd className="max-w-prose font-text text-[1.0625rem] leading-relaxed">{d}</dd></div>)}</dl>
    </section>
  );
}

async function Share() {
  await io();
  return <>{env().PLATFORM_FEE_BPS / 100}% of it</>;
}
async function Start() {
  const { userId } = await getViewer(), d = userId ? await designerForUser(userId) : undefined;
  if (d && d.status !== "draft") return <Link href="/designer" className="btn btn-go">Go to your studio</Link>;
  return <Link href="/offer-design/start" className="btn btn-go">{d ? "Carry on setting up" : "Set up your profile"}</Link>;
}
async function Try() {
  await io();
  return <TryPrice feeBps={env().PLATFORM_FEE_BPS} wage={casualWage()} />;
}

async function Rest() {
  await io();
  const fee = env().PLATFORM_FEE_BPS / 100, kinds = await specialisations();
  const asks: [string, ReactNode][] = [
    ["Who can join?", "Students, hobbyists and professionals, from 18 up. You do not need a degree, a business or past customers. You do need work of your own to show."],
    ["Is this a job?", "No, you work for yourself. You pick the briefs, set the price and decide how to do the work. It also means no wage, super or sick leave from us, and you look after your own tax."],
    ["What do you take?", `${fee}% of your price. Card fees come out of our share. There is no joining or monthly fee.`],
    ["When am I paid?", `When the customer approves your files, or ${count(POLICY.designReviewDays, "day")} after you send them if they say nothing. Your balance goes to your bank through Stripe.`],
    ["What do I have to send?", "At least one STL, 3MF, OBJ or STEP file, so it can be printed. Add source files, drawings or notes if your quote promised them."],
    ["What if they keep asking for changes?", "Your quote sets how many rounds are included. Once those are used, they have to agree on more with you first."],
    ["Who owns the design?", <>Whatever your quote says. If it says nothing, you keep the copyright and the customer can use, change and print the files for good. The full wording is in <Link href="/terms#designs" className="link">our terms</Link>.</>],
    ["What if I cannot finish?", "Hand the project back and tell them why. They get a full refund and can send the same brief to someone else, so sooner is kinder than later."],
  ];
  return (
    <>
      <section className="wrap py-16 md:py-24" aria-labelledby="kinds">
        <h2 id="kinds" className="text-3xl">What you can be asked for</h2>
        <p className="prose mt-4">Pick as many as you like. Customers looking for that kind of work see you first.</p>
        <ul className="mt-9 border-t-2 border-ink sm:columns-2 sm:gap-x-14">{kinds.map((k) => <li key={k.id} className="break-inside-avoid border-b border-line py-4"><h3 className="text-xl">{k.name}</h3><p className="mt-0.5 text-ash">{k.blurb}</p></li>)}</ul>
      </section>
      <section className="border-t-2 border-ink" aria-labelledby="ask">
        <div className="wrap py-16 md:py-24">
          <h2 id="ask" className="text-3xl">Before you join</h2>
          <dl className="mt-9 grid gap-x-14 gap-y-9 md:grid-cols-2">{asks.map(([q, a]) => <div key={q}><dt className="text-lg font-extrabold tracking-tight">{q}</dt><dd className="mt-1.5 max-w-prose font-text text-[1.0625rem] leading-relaxed">{a}</dd></div>)}</dl>
          <Link href="/offer-design/start" className="btn btn-plain mt-12">Set up your profile</Link>
        </div>
      </section>
    </>
  );
}
