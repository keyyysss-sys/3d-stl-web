import Image from "next/image";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { BRAND } from "@/config";
import { count, km, moneyShort } from "@/lib/format";
import { getPlace } from "@/server/place";
import { categories, designers, designs, makers, near, newServices } from "@/server/public";
import { DemoTag, Rating, Studies } from "@/ui/bits";
import { DesignCard, PricesNote } from "@/ui/design-card";
import { KnobDrawing } from "@/ui/drawing";
import { UploadButton } from "@/ui/drop";
import { MakerMap } from "@/ui/map";
import { PlaceForm } from "@/ui/place-form";
import { Track } from "@/ui/track";
import { AVAILABLE, plain } from "@/ui/words";

export default function Home() {
  return (
    <>
      <Track event="landing" />
      <Hero />
      <Suspense fallback={<Holding />}><Ready /></Suspense>
      <Suspense fallback={<Holding />}><Nearby /></Suspense>
      <FixIt />
      <Suspense><People /></Suspense>
      <Steps />
      <Join />
    </>
  );
}

const Holding = () => <div className="wrap py-20"><div className="hold h-96" /></div>;

/* -------------------------------------------------------------------------- */

const row = "flex min-h-16 w-full cursor-pointer items-center justify-between gap-4 border-t-2 border-ink px-5 py-3 text-left hover:bg-ink hover:text-paper sm:px-6";
const Row = ({ title, detail }: { title: string; detail: ReactNode }) => <><span className="text-lg leading-tight font-extrabold tracking-tight">{title}</span><span className="figures text-right text-sm leading-tight">{detail}</span></>;

function Hero() {
  return (
    <section className="relative overflow-hidden bg-bed">
      <div className="absolute inset-y-0 right-0 hidden w-[118%] translate-x-[14%] md:block lg:w-[calc(100%+6rem)] lg:translate-x-24 xl:w-[max(calc(100%+6rem),96rem)]">
        <Image src="/renders/hero-wide.webp" alt="" fill priority quality={85} sizes="(min-width: 52rem) 120vw, 1px" className="object-cover object-[100%_60%]" />
      </div>
      <div className="wrap relative pt-10 pb-0 md:pt-14 md:pb-16 lg:pt-20 lg:pb-24">
        <h1 className="max-w-[11ch] text-4xl font-extrabold">{BRAND.tagline}</h1>
        <div className="sign mt-6 max-w-[34rem] overflow-hidden p-[3px] md:mt-8">
          <p className="px-5 pt-4 text-lg leading-snug font-extrabold tracking-tight sm:px-6 sm:pt-5">Someone near you can draw it, fix it or 3D print it.</p>
          <form action="/search" role="search" className="flex gap-2 p-3 sm:p-4">
            <label htmlFor="q" className="sr-only">What do you need?</label>
            <input id="q" name="q" required maxLength={300} placeholder="What do you need?" autoComplete="off" enterKeyHint="search" className="input min-w-0 flex-1" />
            <button className="btn btn-go px-5">Search</button>
          </form>
          <Link href="/designs" className={row}><Row title="Find something to print" detail={<Suspense fallback="Ready-made designs"><DesignCount /></Suspense>} /></Link>
          <UploadButton className={row}><Row title="Upload a 3D file" detail="STL, 3MF, OBJ, STEP" /></UploadButton>
          <Link href="/brief" className={`${row} rounded-b-[6px]`}><Row title="Get something designed" detail={<Suspense fallback="Fixed price or hourly"><DesignFrom /></Suspense>} /></Link>
        </div>
      </div>
      <div className="relative mt-5 aspect-[14/15] md:hidden"><Image src="/renders/hero-tall.webp" alt="" fill priority quality={85} sizes="(min-width: 52rem) 1px, 100vw" className="object-cover" /></div>
      <p className="wrap relative pb-4 text-xs text-[#3c4043] md:absolute md:right-0 md:bottom-4 md:left-0 md:pb-0 md:text-right">
        <span className="md:rounded-picture md:bg-bed/85 md:px-2 md:py-1">Spur gear, 24 teeth, stopped at layer 37 of 72. Drawn from the slicer’s own toolpath, not a photo.</span>
      </p>
    </section>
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

async function Ready() {
  await io();
  const [{ items }, cats] = await Promise.all([designs({ limit: 9 }), categories()]);
  if (!items.length) return null;
  const [first, ...rest] = items;
  return (
    <section className="wrap pt-14 md:pt-20" aria-labelledby="ready">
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

/** Reads like the distance board on a country road: place on the left, kilometres on the right. */
async function Nearby() {
  await io();
  const place = await getPlace();
  const list = await makers({ from: near(place), limit: 60 });
  return (
    <section className="mt-20 bg-road py-14 md:mt-28 md:py-20" aria-labelledby="nearby">
      <div className="wrap grid items-center gap-x-14 gap-y-10 lg:grid-cols-[7fr_5fr]">
        <div>
          <h2 id="nearby" className="text-3xl">{place ? `Makers near ${place.suburb}` : "Makers around Australia"}</h2>
          <div className="mt-5 max-w-md"><PlaceForm place={place} label={place ? "Change suburb" : "See who is closest to you"} /></div>
          {list.length ? (
            <ol className="mt-8 border-t-[3px] border-ink">
              {list.slice(0, 6).map((m) => (
                <li key={m.id} className="border-b-[1.5px] border-ink">
                  <Link href={`/printers/${m.slug}`} className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 py-3.5 hover:bg-ink hover:px-3 hover:text-paper motion-safe:transition-[padding]">
                    <span className="text-2xl leading-none font-extrabold tracking-tight">{m.suburb}</span>
                    <span className="figures row-span-2 self-center text-2xl font-extrabold tracking-tight whitespace-nowrap">{m.distanceKm === null ? m.state : km(m.distanceKm).replace("About ", "")}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm">{m.displayName}{m.isDemo && <DemoTag />}<span className="opacity-70">{[...new Set(m.printers.flatMap((p) => p.materials.map((x) => plain(x.name))))].slice(0, 5).join(", ")}</span></span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <p className="mt-8 border-y-2 border-ink py-6 text-lg">No makers are taking orders yet. <Link href="/sell" className="link font-bold">Be the first</Link>.</p>}
          <div className="mt-6 flex flex-wrap gap-x-8 gap-y-2"><Link href="/printers" className="link font-bold">See everyone and what they print with</Link></div>
        </div>
        <MakerMap className="mx-auto w-full max-w-xl" pins={list.filter((m) => m.publicLat !== null).map((m, i) => ({ id: m.id, label: `${m.displayName}, ${m.suburb}`, lat: m.publicLat!, lng: m.publicLng!, near: !!place && i === 0 }))} you={place && { ...place, label: place.suburb }} />
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function FixIt() {
  return (
    <section className="wrap grid items-center gap-x-14 gap-y-8 py-16 md:py-24 lg:grid-cols-[7fr_5fr]" aria-labelledby="fix">
      <KnobDrawing className="order-last lg:order-first" />
      <div>
        <h2 id="fix" className="text-3xl">Something snapped? Have the part remade.</h2>
        <p className="prose mt-5">Take a few photos with a ruler in the picture and tell us what it came off. A designer rebuilds the part, you approve it, and it goes straight to a printer near you.</p>
        <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3">
          <Link href="/brief/fix" className="btn btn-plain">Start with a photo</Link>
          <Link href="/designs?in=parts" className="link font-bold">See ready-made parts</Link>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */


async function People() {
  await io();
  const [people, services] = await Promise.all([designers({ limit: 4 }), newServices(6)]);
  const shown = people.slice(0, 3);
  if (!shown.length) return null;
  return (
    <>
      <section className="wrap" aria-labelledby="people">
        <h2 id="people" className="border-t-2 border-ink pt-14 text-3xl md:pt-20">Designers taking briefs</h2>
        {shown.some((d) => d.student) && <p className="prose mt-4">We list students first, to help them get their first paid jobs. <Link href="/offer-design#students" className="link">Studying design or engineering?</Link></p>}
        <ul className="mt-8">
          {shown.map((d) => (
            <li key={d.id} className="grid gap-x-8 gap-y-5 border-t border-line py-7 md:grid-cols-[minmax(0,4fr)_minmax(0,6fr)] md:py-9">
              <div>
                <h3 className="text-xl"><Link href={`/designers/${d.slug}`} className="hover:underline">{d.displayName}</Link> {d.isDemo && <span className="align-middle"><DemoTag /></span>}</h3>
                <p className="mt-1.5 max-w-sm font-text text-lg leading-snug">{d.headline}</p>
                {d.student && <p className="mt-3 text-sm"><Studies s={d.student} /></p>}
                <p className={`${d.student ? "mt-0.5" : "mt-3"} text-sm text-ash`}>{d.suburb}, {d.state}. {AVAILABLE[d.availability]}. <Rating sum={d.ratingSum} count={d.ratingCount} /></p>
                <p className="mt-3 text-sm">{d.services[0] ? <>{d.services[0].title}, <b className="figures">{moneyShort(d.services[0].priceCents)}{d.services[0].pricing === "hourly" ? " an hour" : ""}</b></> : <>Projects from <b className="figures">{moneyShort(d.minimumProjectCents)}</b></>}</p>
              </div>
              <Link href={`/designers/${d.slug}`} tabIndex={-1} aria-hidden className="grid grid-cols-3 gap-2 md:gap-3">
                {d.portfolio.slice(0, 3).map((p) => (
                  <span key={p.id} className="relative block aspect-[4/3] overflow-hidden rounded-picture bg-bed">
                    {(p.imagePath || p.imageFileId) && <Image src={p.imagePath ?? `/api/files/${p.imageFileId}`} alt="" fill sizes="(min-width: 52rem) 20vw, 33vw" className="object-cover" />}
                  </span>
                ))}
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/designers" className="link font-bold">See all designers</Link>
      </section>
      {services.length > 0 && (
        <section className="wrap pt-16 md:pt-20" aria-labelledby="services">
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
  ["Pick a design or send a file", "Choose something ready-made, upload your own model, or have one drawn for you."],
  ["See the whole price", "Our slicer works out the real print time and plastic. The nearest maker who can do it is already chosen, and delivery is on the same page."],
  ["A maker prints it", "They have a set time to accept. If they cannot, the job moves to the next nearest maker and you are told."],
  ["Check it, then they are paid", "The maker is paid after your print arrives and you have had time to look it over."],
];
function Steps() {
  return (
    <section className="wrap pt-20 pb-16 md:pt-28 md:pb-24" aria-labelledby="steps">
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

function Join() {
  return (
    <section className="grid border-t-2 border-ink md:grid-cols-2" aria-label="Work with us">
      {[["/sell", "Own a printer?", "Put it to work for somebody nearby. Set your own rates, take the jobs you want and pause whenever you like.", "Sell printing services"], ["/offer-design", "Learning to design?", "Draw something a stranger really needs, and be paid when they approve it. Students are listed first. Hobbyists and professionals are welcome too.", "Offer design services"]].map(([href, title, body, cta], i) => (
        <div key={href} className={i ? "border-t-2 border-ink md:border-t-0 md:border-l-2" : ""}>
          {/* Half of the page width each, so both halves line up with everything above on a wide screen. */}
          <div className={`max-w-[42.5rem] px-[clamp(1rem,4vw,3rem)] py-14 md:py-20 ${i ? "" : "md:ml-auto"}`}>
            <h2 className="text-3xl">{title}</h2>
            <p className="prose mt-4 max-w-md">{body}</p>
            <Link href={href} className="btn btn-plain mt-7">{cta}</Link>
          </div>
        </div>
      ))}
    </section>
  );
}
