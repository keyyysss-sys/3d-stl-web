import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { asTitle, hobby, type Hobby } from "@/lib/hobbies";
import { getPlace } from "@/server/place";
import { anybody, designers, designs, hobbies, makers, near } from "@/server/public";
import { DesignCard, PricesNote } from "@/ui/design-card";
import { UploadButton, UploadTile } from "@/ui/drop";
import { Block, CardsHold, Holding, Line } from "@/ui/hold";
import { MatBand, Thing, topOf, type Top } from "@/ui/mat";
import { NameTag } from "@/ui/name-tag";
import { DesignerCard, designerTag, MakerCard, makerTag, PEOPLE } from "@/ui/people";
import { PlaceForm } from "@/ui/place-form";
import { Track } from "@/ui/track";

type Props = PageProps<"/into/[hobby]">;
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const h = hobby((await params).hobby);
  if (!h) return { title: "Page not found" };
  await io();
  const some = (await hobbies()).some((x) => x.id === h.id);
  return { title: `Into ${h.name}`, description: `3D prints for people into ${h.name}, and people into it who can print or draw one for you. ${h.makes}`, robots: some ? undefined : { index: false } };
}

export default function Page({ params }: Props) {
  return <Suspense fallback={<Coming />}><Into params={params} /></Suspense>;
}

const Coming = () => (
  <Holding>
    <MatBand className="min-h-[46rem] pt-[calc(var(--cm)*3)] pb-[calc(var(--cm)*3)] sm:min-h-[35rem] lg:min-h-0"><Line n={2} className="max-w-[9ch] text-4xl" /><Line n={2} className="mt-6 max-w-md text-xl" /><div className="mt-8 flex flex-wrap gap-3"><Block className="h-13 w-48" /><Block className="h-13 w-56" /></div></MatBand>
    <div className="wrap pt-14 pb-20 md:pt-20"><Line className="w-72 text-3xl" /><CardsHold n={4} className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 md:gap-x-6 lg:grid-cols-4" /></div>
  </Holding>
);

const SHOWN = 8, PRINT = 6, DRAW = 3;

/** One hobby: what gets printed for it, and who around here is into it too. */
async function Into({ params }: { params: Props["params"] }) {
  const h = hobby((await params).hobby);
  if (!h) notFound();
  await io();
  const place = await getPlace();
  const [{ items, total }, print, draw, all, there] = await Promise.all([designs({ into: h.id, limit: SHOWN }), makers({ from: near(place), into: h.id, limit: 60 }), designers({ into: h.id, limit: 60 }), hobbies(), anybody()]);
  const nobody = !print.length && !draw.length;
  const parts = items.filter((d) => topOf(d.slug)).slice(0, 4);
  const tags = [print[0] && { href: `/printers/${print[0].slug}`, tag: makerTag(print[0]) }, draw[0] && { href: `/designers/${draw[0].slug}`, tag: designerTag(draw[0]) }, print[1] && { href: `/printers/${print[1].slug}`, tag: makerTag(print[1]) }].filter((x) => !!x);
  return (
    <>
      <Track event="landing" />
      <MatBand aria-label={`Into ${h.name}`} className="grid items-center gap-x-[calc(var(--cm)*3)] gap-y-[calc(var(--cm)*2.5)] pt-[calc(var(--cm)*3)] pb-[calc(var(--cm)*3)] lg:grid-cols-[calc(var(--cm)*22)_minmax(0,1fr)]">
        <div>
          <h1 className="text-4xl">Into {h.name}</h1>
          <p className="mt-6 w-fit max-w-md bg-mat text-xl">{h.makes}</p>
          <div className="mt-8 flex flex-wrap items-start gap-3">
            <UploadButton className="btn btn-plain">Upload a 3D file</UploadButton>
            <Link href="/brief" className="btn btn-plain">Get something designed</Link>
          </div>
        </div>
        {parts.length > 0 ? (
          <ul aria-label="Some of the designs below" className="flex flex-wrap items-start gap-x-[calc(var(--cm)*2)] gap-y-[calc(var(--cm)*2.5)] pb-[var(--cm)]">
            {parts.map((d) => <li key={d.id}><Thing slug={d.slug as Top} name={short(d.title)} eager /></li>)}
          </ul>
        ) : tags.length > 0 && <div className="grid gap-[var(--cm)] sm:grid-cols-2">{tags.map((t) => <NameTag key={t.href} tag={t.tag} href={t.href} />)}</div>}
      </MatBand>

      {items.length > 0 ? (
        <section className="wrap pt-14 md:pt-20" aria-labelledby="ready">
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3"><h2 id="ready" className="text-3xl">Ready to print</h2><PricesNote items={items} className="max-w-sm" /></div>
          <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 md:gap-x-6 lg:grid-cols-4">{items.map((d) => <li key={d.id} className="flex"><DesignCard d={d} className="w-full" /></li>)}{items.length % 4 > 0 && <li className={items.length % 2 ? undefined : "max-lg:hidden"}><UploadTile /></li>}</ul>
          {total > SHOWN && <p className="mt-9"><Link href={`/designs?into=${h.id}`} className="link font-bold">See all {total}</Link></p>}
        </section>
      ) : (
        <section className="wrap pt-14 md:pt-20" aria-labelledby="ready">
          <h2 id="ready" className="max-w-2xl text-3xl">Nothing ready-made for this yet</h2>
          <p className="prose mt-4">Found a file somewhere else? Upload it and see a price. Or tell somebody what you need, and they draw it for you.{" "}<Link href="/sell-designs" className="link">Drawn something yourself?</Link> List it here for the next person.</p>
        </section>
      )}

      <section className="wrap pt-20 md:pt-24" aria-labelledby="who">
        {nobody ? (
          <>
            <h2 id="who" className="text-3xl">Nobody here has said they are into {h.name}{there !== "open" && " yet"}</h2>
            <p className="prose mt-4">{there === "open"
              ? <>That makes no difference to getting it made. We go by distance, and by whose printer can do the job. <Link href="/printers" className="link">See everyone who prints</Link>, or <Link href="/sell" className="link">join in</Link> and be the first.</>
              : <><Link href="/sell" className="link">Join in</Link> and be the first.</>}</p>
          </>
        ) : (
          <>
            <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[1fr_24rem]">
              <div><h2 id="who" className="text-3xl">People into {h.name} too</h2><p className="prose mt-4">Good people to ask what works. It never decides who gets a job: that goes by distance, and by whose printer can do it.</p></div>
              {print.length > 0 && <PlaceForm place={place} label={place ? "Change suburb" : "See who is closest to you"} />}
            </div>
            <ul className={cx(PEOPLE, "mt-8")}>
              {print.slice(0, PRINT).map((m) => <li key={m.id}><MakerCard m={m} /></li>)}
              {draw.slice(0, DRAW).map((d) => <li key={d.id}><DesignerCard d={d} /></li>)}
              <li><You h={h} /></li>
            </ul>
            {(print.length > PRINT || draw.length > DRAW) && (
              <p className="flex flex-wrap gap-x-8 gap-y-2 font-bold">
                {print.length > PRINT && <Link href={`/printers?into=${h.id}`} className="link">See everyone who prints and is into {h.name}</Link>}
                {draw.length > DRAW && <Link href={`/designers?into=${h.id}`} className="link">See every designer into {h.name}</Link>}
              </p>
            )}
          </>
        )}
      </section>

      <nav className="wrap pt-10 pb-20 md:pb-28" aria-labelledby="else">
        <h2 id="else" className="border-t-2 border-ink pt-8 text-2xl">What else are you into?</h2>
        <p className="mt-4 max-w-[56rem] text-xl leading-[1.7] font-bold">{all.filter((x) => x.id !== h.id).map((x, i, rest) => <span key={x.id}><Link href={`/into/${x.id}`} className="link whitespace-nowrap">{i ? x.name : asTitle(x)}</Link>{i < rest.length - 1 && ", "}</span>)}</p>
      </nav>
    </>
  );
}

/** The space for whoever joins next. */
const You = ({ h }: { h: Hobby }) => (
  <>
    <div className="grid min-h-52 content-center rounded-mat border-[3px] border-dashed border-mat p-7"><p className="font-marker text-[3rem] leading-none font-bold text-mat">You?</p><p className="mt-3 max-w-64">Into {h.name}, with a printer at home or good at drawing things in 3D? Put your name here.</p></div>
    <p className="flex flex-wrap gap-x-6 gap-y-1 font-bold"><Link href="/sell" className="link">Sell printing services</Link><Link href="/offer-design" className="link">Offer design services</Link></p>
  </>
);
/** "Star knob for an M8 bolt" is a listing's name. On the mat there is room for the thing itself. */
const short = (title: string) => title.split(/,| for | with | that /)[0];
