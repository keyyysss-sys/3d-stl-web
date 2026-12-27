import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense, type CSSProperties, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { count, moneyShort } from "@/lib/format";
import { asTitle } from "@/lib/hobbies";
import { getPlace } from "@/server/place";
import { categories, designers, designs, hobbies, makers, near, newServices } from "@/server/public";
import { DesignCard, PricesNote } from "@/ui/design-card";
import { KnobDrawing } from "@/ui/drawing";
import { UploadButton } from "@/ui/drop";
import { MakerMap, pinsOf } from "@/ui/map";
import { MatBand, Thing, type Top } from "@/ui/mat";
import { BlankTag, NameTag } from "@/ui/name-tag";
import { DesignerCard, designerTag, MakerCard, makerTag, PEOPLE } from "@/ui/people";
import { PlaceForm } from "@/ui/place-form";
import { Track } from "@/ui/track";

export default function Home() {
  return (
    <>
      <Track event="landing" />
      <Hero />
      <Suspense><Into /></Suspense>
      <Suspense fallback={<Holding />}><Ready /></Suspense>
      <Suspense fallback={<Holding />}><Nearby /></Suspense>
      <FixIt />
      <Suspense><Designers /></Suspense>
      <Steps />
      <Join />
    </>
  );
}

const Holding = () => <div className="wrap py-20"><div className="hold h-96" /></div>;

/* -------------------------------------------------------------------------- */

const row = "flex min-h-[3.875rem] w-full cursor-pointer items-center justify-between gap-4 border-t-[1.5px] border-ink px-5 py-3 text-left hover:bg-ink hover:text-paper";
const Row = ({ title, detail }: { title: string; detail: ReactNode }) => <><span className="text-lg leading-tight font-extrabold tracking-tight">{title}</span><span className="figures text-right text-sm leading-tight">{detail}</span></>;

/** Parts from our own library and where they lie, in centimetres from the left of the text and the top of the mat: on a phone, then on anything wider. */
const PARTS: { slug: Top; name: string; phone?: [number, number]; desk?: [number, number]; label?: string; className?: string }[] = [
  { slug: "spur-gear-24", name: "Spur gear", phone: [0, 1], desk: [50, 7] },
  { slug: "star-knob-m8", name: "Star knob", phone: [7.2, 1.2], desk: [25, 15.5] },
  { slug: "control-knob-6mm", name: "Control knob", phone: [14.2, 1.8], desk: [57.5, 1], label: "max-md:sr-only" },
  { slug: "hex-key-stand", name: "Hex key stand", phone: [0, 8.2], desk: [32, 15.5] },
  { slug: "chair-foot-25", name: "Chair foot", phone: [14.4, 8.6], label: "max-md:sr-only" },
  { slug: "fluted-planter", name: "Planter", phone: [19.5, 1], desk: [25, 1], className: "max-sm:hidden" },
  { slug: "shelf-bracket", name: "Shelf bracket", desk: [40, 1] },
  { slug: "twist-pen-pot", name: "Pen pot", desk: [47, 13.6] },
  { slug: "marble-maze", name: "Marble maze", desk: [58.5, 8] },
];

/** Only what is still listed can be opened. Until we know, the parts are pictures and nothing more. */
async function Parts() {
  await io();
  const { items } = await designs({ sourceId: "originals", limit: 100 });
  return <Laid listed={items.map((d) => d.slug)} />;
}
const Laid = ({ listed }: { listed?: string[] }) => (
  <ul aria-label="Some of the designs on this site" className="relative h-[calc(var(--cm)*15)] md:pointer-events-none md:absolute md:inset-0 md:h-auto md:*:pointer-events-auto">
    {PARTS.filter((p) => !listed || listed.includes(p.slug)).map(({ slug, name, phone, desk, label, className }) => (
      <li key={slug} className={cx("absolute top-[calc(var(--cm)*var(--y))] left-[calc(var(--cm)*var(--x))] md:top-[calc(var(--cm)*var(--dy))] md:left-[calc(var(--cm)*var(--dx))]", !phone && "max-md:hidden", !desk && "md:hidden", className)} style={{ "--x": phone?.[0], "--y": phone?.[1], "--dx": desk?.[0], "--dy": desk?.[1] } as CSSProperties}>
        <Thing slug={slug} name={name} still={!listed} eager={!!phone && !!desk && (!className || "40rem")} label={label} />
      </li>
    ))}
  </ul>
);

const TAGS = "relative z-10 grid grid-cols-2 gap-[var(--cm)] md:mt-[calc(var(--cm)*2)] md:grid-cols-4 xl:absolute xl:top-[calc(var(--cm)*24)] xl:left-[calc(var(--cm)*25)] xl:mt-0 xl:w-[min(100%-var(--cm)*25,var(--cm)*29)] xl:grid-cols-3 min-[106rem]:w-[calc(var(--cm)*29)]";
/** Real people from the site, whoever is nearest first, and one tag nobody has written on yet. */
async function Tags() {
  await io();
  const place = await getPlace();
  const [ms, ds] = await Promise.all([makers({ from: near(place), limit: 2 }), designers({ limit: 1 })]);
  const people = [ms[0] && { slug: `/printers/${ms[0].slug}`, tag: makerTag(ms[0]) }, ds[0] && { slug: `/designers/${ds[0].slug}`, tag: designerTag(ds[0]) }, ms[1] && { slug: `/printers/${ms[1].slug}`, tag: makerTag(ms[1]) }].filter((x) => !!x);
  return (
    <div className={TAGS}>
      {people.map((p, i) => <NameTag key={p.slug} tag={p.tag} href={p.slug} className={i === 2 ? "xl:hidden" : undefined} />)}
      <BlankTag href="/sell" does="Prints in your street">Got a printer? Write your name here.</BlankTag>
      {people.length < 2 && <BlankTag href="/offer-design" does="Designs at your desk">Good at drawing things in 3D? Join in.</BlankTag>}
    </div>
  );
}

function Hero() {
  return (
    <MatBand aria-label="Find, upload or ask for a print" className="pt-[calc(var(--cm)*0.8)]">
      <div className="relative pb-[calc(var(--cm)*2)] xl:min-h-[calc(var(--cm)*32)]">
        <h1 className="pointer-events-none relative z-10 max-w-[11ch] pt-[calc(var(--cm)*1.8)] text-4xl font-extrabold">Someone near you can print that.</h1>
        <div className="lying relative z-10 mt-[calc(var(--cm)*1.4)] w-full overflow-hidden rounded-picture bg-paper text-ink md:w-[calc(var(--cm)*22)]">
          <form action="/search" role="search" className="flex gap-2 p-4">
            <label htmlFor="q" className="sr-only">What do you need?</label>
            <input id="q" name="q" required maxLength={300} placeholder="What do you need?" autoComplete="off" enterKeyHint="search" className="input min-w-0 flex-1" />
            <button className="btn btn-go px-5">Search</button>
          </form>
          <Link href="/designs" className={row}><Row title="Find something to print" detail={<Suspense fallback="Ready-made designs"><DesignCount /></Suspense>} /></Link>
          <UploadButton className={row}><Row title="Upload a 3D file" detail="STL, 3MF, OBJ, STEP" /></UploadButton>
          <Link href="/brief" className={row}><Row title="Get something designed" detail={<Suspense fallback="Fixed price or hourly"><DesignFrom /></Suspense>} /></Link>
        </div>
        <Suspense fallback={<Laid />}><Parts /></Suspense>
        <Suspense fallback={<div className={TAGS} aria-hidden>{[0, 1, 2].map((i) => <div key={i} className="min-h-32 rounded-[9px] border-2 border-dashed border-print/60" />)}</div>}><Tags /></Suspense>
        {/* Mats have a blank panel printed in the grid with the maker's name in it. This is ours. */}
        <p className="relative z-10 mt-[calc(var(--cm)*1.5)] max-w-[30rem] text-sm text-print xl:absolute xl:top-[calc(var(--cm)*27)] xl:left-px xl:mt-0 xl:flex xl:h-[calc(var(--cm)*3)] xl:w-[calc(var(--cm)*20-2px)] xl:max-w-none xl:items-center xl:bg-mat xl:pr-3">Everything here is to scale, and one square is a centimetre. The parts are drawn from the printer’s own path. They are not photos.</p>
      </div>
    </MatBand>
  );
}

async function DesignCount() {
  await io();
  const { total } = await designs({ limit: 1 });
  return <>{count(total, "design")} ready to go</>;
}
async function DesignFrom() {
  await io();
  const fixed = (await newServices(50)).filter((s) => s.pricing === "fixed").map((s) => s.priceCents);
  return <>{fixed.length ? `Fixed prices from ${moneyShort(Math.min(...fixed))}` : "Fixed price or hourly"}</>;
}

/* -------------------------------------------------------------------------- */

/** Everybody here came to it from something else. Reads as one long sentence, and every word in it opens a page. */
async function Into() {
  await io();
  const all = await hobbies();
  if (!all.length) return null;
  return (
    <section className="wrap pt-14 md:pt-20" aria-labelledby="into">
      <h2 id="into" className="text-3xl">What are you into?</h2>
      <ul className="mt-6 max-w-[64rem] text-[clamp(1.5rem,1.1rem+1.5vw,2.25rem)] leading-[1.5] font-bold tracking-tight md:mt-7">
        {all.map((h, i) => <li key={h.id} className="inline"><Link href={`/into/${h.id}`} className="link whitespace-nowrap decoration-mat decoration-[3px] hover:bg-mat hover:text-paper hover:decoration-transparent">{i ? h.name : asTitle(h)}</Link>{i < all.length - 1 && ", "}</li>)}
      </ul>
      <p className="prose mt-6">Pick one. You will see what people print for it, and who near you is into it too.</p>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

async function Ready() {
  await io();
  const [{ items }, cats] = await Promise.all([designs({ limit: 9 }), categories()]);
  if (!items.length) return null;
  const [first, ...rest] = items;
  return (
    <section className="wrap pt-20 md:pt-28" aria-labelledby="ready">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
        <h2 id="ready" className="text-3xl">Ready to print</h2>
        <PricesNote items={items} className="max-w-sm" />
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 md:gap-x-6 lg:grid-cols-4">
        <DesignCard d={first} big className="col-span-2 lg:row-span-2" sizes="(min-width: 66rem) 50vw, 100vw" />
        {rest.slice(0, 8).map((d) => <DesignCard key={d.id} d={d} />)}
      </div>
      <nav aria-label="Categories" className="mt-12 border-t-2 border-ink">
        <ul className="grid sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-6">
          {cats.filter((c) => c.n > 0).map((c) => (
            <li key={c.id} className="border-b border-line">
              <Link href={`/designs?in=${c.id}`} className="flex items-baseline justify-between gap-4 py-3.5 hover:underline"><span className="font-bold">{c.name}</span><span className="figures text-sm text-ash">{c.n}</span></Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

/** People first, then the machines they have. */
async function Nearby() {
  await io();
  const place = await getPlace();
  const list = await makers({ from: near(place), limit: 60 });
  return (
    <section className="wrap pt-20 md:pt-28" aria-labelledby="nearby">
      <div className="grid items-end gap-x-14 gap-y-8 lg:grid-cols-[1fr_22rem]">
        <div>
          <h2 id="nearby" className="max-w-2xl text-3xl">{place ? `People near ${place.suburb} who can print it` : "People around Australia who can print it"}</h2>
          <p className="prose mt-4">Somebody with a printer at home, who would rather it was making something you need than sitting still.</p>
          <div className="mt-6 max-w-md"><PlaceForm place={place} label={place ? "Change suburb" : "See who is closest to you"} /></div>
        </div>
        <MakerMap className="w-full max-lg:hidden" pins={pinsOf(list, place)} you={place && { ...place, label: place.suburb }} />
      </div>
      {list.length ? (
        <ul className={cx(PEOPLE, "mt-9")}>{list.slice(0, 3).map((m, i) => <li key={m.id} className={i === 2 ? "max-lg:hidden!" : undefined}><MakerCard m={m} /></li>)}</ul>
      ) : <p className="mt-8 border-y-2 border-ink py-6 text-lg">Nobody is taking print jobs yet. <Link href="/sell" className="link font-bold">Be the first</Link>.</p>}
      <p><Link href="/printers" className="link font-bold">See everyone and what they print with</Link></p>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function FixIt() {
  return (
    <div className="mt-20 md:mt-28">
      <MatBand mat="blue" aria-labelledby="fix" className="grid items-center gap-x-16 gap-y-12 pt-16 pb-16 md:pt-24 md:pb-24 lg:grid-cols-[5fr_6fr]">
        <div>
          <h2 id="fix" className="text-3xl">Something snapped? Have the part remade.</h2>
          <p className="prose mt-5">Take a few photos with a ruler in the picture and tell us what it came off. Somebody who loves this kind of puzzle rebuilds the part, you approve it, and it goes straight to a printer near you.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3">
            <Link href="/brief/fix" className="btn btn-plain">Start with a photo</Link>
            <Link href="/designs?in=parts" className="link font-bold">See ready-made parts</Link>
          </div>
        </div>
        <div className="relative">
          {/* The drawing is 106 mm wide. Where there is room it is exactly twice the size of the part beside it, which the grid lets people check. */}
          <div className="lying rounded-picture bg-paper p-5 text-ink lg:ml-auto lg:w-fit lg:p-7"><KnobDrawing className="lg:w-[calc(var(--cm)*21.2)]" /><p className="mt-1 text-right font-drawing text-sm max-lg:hidden">Scale 2:1</p></div>
          <div className="absolute -bottom-[calc(var(--cm)*1.6)] left-[calc(var(--cm)*1)] lg:left-[calc(100%-var(--cm)*20)]"><Thing slug="control-knob-6mm" name="Control knob" still label="sr-only" /></div>
        </div>
      </MatBand>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

async function Designers() {
  await io();
  const [people, services] = await Promise.all([designers({ limit: 3 }), newServices(6)]);
  if (!people.length) return null;
  return (
    <>
      <section className="wrap pt-20 md:pt-28" aria-labelledby="people">
        <h2 id="people" className="text-3xl">Nothing like it exists? Somebody can draw it.</h2>
        {people.some((d) => d.student) && <p className="prose mt-4">Students are listed first, to help them get their first paid jobs. <Link href="/offer-design#students" className="link">Studying design or engineering?</Link></p>}
        <ul className={cx(PEOPLE, "mt-9")}>{people.map((d, i) => <li key={d.id} className={i === 2 ? "max-lg:hidden!" : undefined}><DesignerCard d={d} /></li>)}</ul>
        <p><Link href="/designers" className="link font-bold">See all designers</Link></p>
      </section>
      {services.length > 0 && (
        <section className="wrap pt-14 md:pt-20" aria-labelledby="services">
          <h2 id="services" className="text-2xl">Recently added services</h2>
          <div className="mt-5 border-t-2 border-ink">
            {services.map((s) => (
              <Link key={s.id} href={`/designers/${s.slug}`} className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-0.5 border-b border-line py-3.5 hover:underline md:grid-cols-[3fr_2fr_1fr_9rem]">
                <span className="font-bold">{s.title}</span>
                <span className="row-start-2 text-sm text-ash md:row-start-auto">{s.designer}, {s.suburb}</span>
                <span className="figures hidden text-sm text-ash md:block">{count(s.deliveryDays, "day")}</span>
                <span className="figures text-right font-bold">{moneyShort(s.priceCents)}{s.pricing === "hourly" && <span className="text-sm font-normal text-ash"> an hour</span>}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */

const STEPS = [
  ["Say what you need", "Choose something ready-made, upload your own model, or have somebody draw one for you."],
  ["See who can make it, and the whole price", "Our slicer works out the real print time and plastic. The nearest person who can do it is already chosen, and delivery is on the same page."],
  ["They print it", "They have a set time to say yes. If they cannot, the job goes to the next nearest person and you are told."],
  ["Check it, then they are paid", "The money goes to them after your print arrives and you have had time to look it over."],
];
function Steps() {
  return (
    <section className="wrap pt-20 pb-20 md:pt-28 md:pb-28" aria-labelledby="steps">
      <h2 id="steps" className="text-3xl">How an order works</h2>
      <ol className="mt-9 grid gap-x-8 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([title, body], i) => (
          <li key={title} className="border-t-[3px] border-ink pt-4">
            <p className="figures text-2xl font-extrabold">{i + 1}</p>
            <h3 className="mt-3 text-lg">{title}</h3>
            <p className="mt-2 font-text text-[1.0625rem] leading-relaxed">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const JOIN = [
  ["/sell", "Prints in your street", "Own a printer?", "Put it to work for somebody nearby. Set your own rates, take the jobs you want and pause whenever you like.", "Sell printing services"],
  ["/offer-design", "Designs at your desk", "Learning to design?", "Draw something a stranger really needs, and be paid when they approve it. Students are listed first. Hobbyists and professionals are welcome too.", "Offer design services"],
];
/** Two name tags nobody has written on yet. */
function Join() {
  return (
    <MatBand aria-label="Work with us" className="grid gap-x-16 gap-y-14 pt-16 pb-16 md:grid-cols-2 md:pt-24 md:pb-24">
      {JOIN.map(([href, does, title, body, cta]) => (
        <div key={href} className="flex flex-col items-start">
          <div aria-hidden className="w-72 max-w-full rounded-[9px] border-2 border-dashed border-print bg-mat p-1.5">
            <p className="rounded-[5px] border-b-2 border-dashed border-print/60 px-2.5 pt-1 pb-1.5 text-sm font-bold">{does}</p>
            <p className="px-2.5 pt-3 pb-4 font-marker text-[3rem] leading-none font-bold">You?</p>
          </div>
          <h2 className="mt-7 text-3xl">{title}</h2>
          <p className="prose mt-4 max-w-md">{body}</p>
          <Link href={href} className="btn btn-plain mt-7">{cta}</Link>
        </div>
      ))}
    </MatBand>
  );
}
