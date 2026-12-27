import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { moneyShort } from "@/lib/format";
import { hobby } from "@/lib/hobbies";
import { matStyle } from "@/lib/mats";
import { whole } from "@/lib/typed";
import { designers, specialisations } from "@/server/public";
import { PageHead, Rating, Studies } from "@/ui/bits";
import { Block, HeadHold, Holding, Line, Paper, TagHold } from "@/ui/hold";
import { NameTag } from "@/ui/name-tag";
import { designerTag } from "@/ui/people";
import { one, Searched } from "@/ui/searched";
import { WidePicture } from "@/ui/wide-picture";
import { AVAILABLE } from "@/ui/words";

export const metadata: Metadata = { title: "Find a designer", description: "Students, hobbyists and working designers who can draw, fix or rebuild a part and hand it to a printer near you." };
const PAGE = 60;
const ROW = "mat grid items-start gap-[var(--cm)] p-4 pt-7 pl-7 md:p-[calc(var(--cm)*1.75)] md:pl-[calc(var(--cm)*2)] lg:grid-cols-[minmax(0,1fr)_21rem]", WORK = "flex gap-3 md:gap-[var(--cm)]", PHOTO = "lying relative block aspect-square max-w-[18rem] flex-1 overflow-hidden rounded-[3px] border-[6px] border-paper bg-bed md:border-8", TAG = "-mt-8 md:-mt-12 md:ml-[var(--cm)]";

export default function Page({ searchParams }: PageProps<"/designers">) {
  return <Suspense fallback={<Coming />}><Directory params={searchParams} /></Suspense>;
}

const Coming = () => (
  <Holding>
    <div className="wrap pb-24">
      <HeadHold wide="w-96" aside={<Block className="h-13 w-60" />} />
      <div className="flex gap-x-6 gap-y-1 overflow-hidden border-t-2 border-ink pt-3 md:flex-wrap md:pt-4">{["w-20", "w-48", "w-24", "w-32", "w-48", "w-44", "w-28", "w-48", "w-40", "w-28", "w-36"].map((w, i) => <Line key={i} className={cx("shrink-0 border-b-[3px] border-transparent py-1.5", w)} />)}</div>
      <div className="mt-14 border-t-2 border-ink pt-6"><Line className="w-40 text-2xl" /><Line n={2} className="mt-1 max-w-prose" /></div>
      <div className="mt-7 grid gap-8">{[0, 1].map((i) => (
        <div key={i} className={ROW}>
          <div><div className={WORK}>{[0, 1, 2].map((w) => <div key={w} className={cx(PHOTO, w > 1 && "max-md:hidden")} />)}</div><TagHold className={cx("relative z-10 w-full max-w-[21rem]", TAG)} /></div>
          <Paper className="p-5"><Line n={3} className="font-text text-xl leading-snug" /><Line n={4} className="mt-3 text-sm" /><div className="mt-4 flex justify-between border-t border-line pt-4"><Line className="w-32" /><Block className="h-11 w-32" /></div></Paper>
        </div>
      ))}</div>
    </div>
  </Holding>
);

async function Directory({ params }: { params: PageProps<"/designers">["searchParams"] }) {
  const p = await params, q = one(p.q), kinds = await specialisations();
  const kind = kinds.find((k) => k.id === one(p.for)) ?? null, into = hobby(one(p.into));
  const n = whole(one(p.show), PAGE, 480), found = await designers({ specialisationId: kind?.id, into: into?.id, limit: n + 1 }), list = found.slice(0, n);
  const students = list.filter((d) => d.student), others = list.filter((d) => !d.student);
  const brief = (id?: string) => `/brief?${new URLSearchParams({ ...(id && { ask: id }), ...(kind && { for: kind.id }), ...(q && { q }) })}`;
  return (
    <>
      {q && <Searched q={q} here="designers" />}
      <div className="wrap pb-24">
        <PageHead title={kind ? kind.name : "Find a designer"} aside={<Link href={brief()} className="btn btn-go">Describe what you need</Link>}>{kind?.blurb ?? "Look at what people have made. Ask up to five of them for a price, and only pay when you accept one."}</PageHead>
        <nav aria-label="Kinds of work" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:overflow-visible md:px-0">
          <ul className="flex gap-x-6 gap-y-1 border-t-2 border-ink pt-3 whitespace-nowrap max-md:w-max max-md:min-w-full md:flex-wrap md:pt-4">
            {[{ id: null, name: "Everyone" }, ...kinds].map((k) => {
              const on = (kind?.id ?? null) === k.id;
              return <li key={k.name}><Link href={k.id ? `/designers?for=${k.id}` : "/designers"} aria-current={on ? "true" : undefined} className={cx("inline-block border-b-[3px] py-1.5 hover:border-ink", on ? "border-ink font-extrabold" : "border-transparent")}>{k.name}</Link></li>;
            })}
          </ul>
        </nav>
        {into && <p className="mt-8 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-lg"><b>Only people into {into.name}</b><Link href={`/designers${kind ? `?for=${kind.id}` : ""}`} className="link text-sm">Show everybody</Link></p>}
        {students.length > 0 ? (
          <>
            <Group id="students" title="Students" list={students} brief={brief} first>We list students first, to help them get their first paid jobs. It says nothing about how good anybody is, so go by the work.</Group>
            {others.length > 0 && <Group id="others" title="Hobbyists and working designers" list={others} brief={brief} />}
          </>
        ) : list.length ? <Rows list={list} brief={brief} level="h2" first /> : (
          <div className="mt-8 border-t-2 border-ink pt-10"><h2 className="text-xl">{into ? `No designer here has said they are into ${into.name}` : kind ? `Nobody is offering ${kind.name.toLowerCase()} right now` : "No designers are taking work yet"}</h2><p className="mt-2 max-w-prose text-ash">Write your brief anyway. It stays saved, and you can send it as soon as someone suitable joins.</p><div className="mt-6 flex flex-wrap gap-3"><Link href={brief()} className="btn btn-plain">Write a brief</Link>{(kind || into) && <Link href="/designers" className="btn btn-plain">See everyone</Link>}</div></div>
        )}
        {found.length > n && <p className="mt-14"><Link scroll={false} className="btn btn-plain" href={`/designers?${new URLSearchParams({ ...(kind && { for: kind.id }), ...(q && { q }), ...(into && { into: into.id }), show: String(n + PAGE) })}`}>Show more people</Link></p>}
        <section className="mt-20 flex flex-wrap items-center justify-between gap-6 border-t-2 border-ink pt-8"><div><h2 className="text-xl">Do you like making things in CAD?</h2><p className="mt-1 max-w-prose text-ash">Students, hobbyists and professionals can all join. Show your own work and set your own prices.</p></div><Link href="/offer-design" className="btn btn-plain">Offer design services</Link></section>
      </div>
    </>
  );
}

type List = Awaited<ReturnType<typeof designers>>;
type Shown = { list: List; brief: (id: string) => string; /** The first group on the page, whose first pictures load straight away. */ first?: boolean };

function Group({ id, title, children, ...rows }: Shown & { id: string; title: string; children?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-14 border-t-2 border-ink pt-6">
      <h2 id={id} className="text-2xl">{title}</h2>
      {children && <p className="mt-1 max-w-prose text-ash">{children}</p>}
      <Rows {...rows} level="h3" />
    </section>
  );
}

/** One picture of their work. The first row's are the biggest thing on the first screen, and phones show two of them. */
function Photo({ src, first, hidden }: { src: string; first?: boolean; hidden: boolean }) {
  const p = { src, alt: "", fill: true, sizes: "(min-width: 52rem) 22vw, 45vw", className: "object-cover" };
  return first && hidden ? <WidePicture from="52rem" {...p} /> : <Image {...p} alt="" priority={first} />;
}

/** Their work lying on their mat, with their name tag, because people choose a designer by the work. */
function Rows({ list, brief, first, level: Name }: Shown & { level: "h2" | "h3" }) {
  return (
    <ul className="mt-7 grid gap-8">
      {list.map((d, row) => {
        const work = d.portfolio.filter((w) => w.imagePath || w.imageFileId).slice(0, 4);
        return (
          <li key={d.id}>
            <div className={ROW} style={matStyle(d.mat)}>
              <div>
                <div aria-hidden className={WORK}>
                  {work.map((w, i) => <span key={w.id} className={cx(PHOTO, i > 1 && "max-md:hidden")}><Photo src={w.imagePath ?? `/api/files/${w.imageFileId}`} first={first && row === 0} hidden={i > 1} /></span>)}
                </div>
                <NameTag tag={designerTag(d)} as={Name} href={`/designers/${d.slug}`} className={cx("z-10 w-full max-w-[21rem]", work.length > 0 && TAG)} />
              </div>
              <div className="lying rounded-picture bg-paper p-5 text-sm text-ink">
                <p className="font-text text-xl leading-snug">{d.headline}</p>
                {d.student && <p className="mt-3"><Studies s={d.student} /></p>}
                <p className={d.student ? "mt-0.5" : "mt-3"}>{AVAILABLE[d.availability]}. <Rating sum={d.ratingSum} count={d.ratingCount} /></p>
                <p className="mt-2 text-ash">{d.specs.map((s) => s.name).join(", ")}</p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-line pt-4"><p className="figures">Projects from <b className="text-lg">{moneyShort(d.minimumProjectCents)}</b></p><Link href={brief(d.id)} className="btn btn-sm btn-plain" aria-label={`Ask for a price from ${d.displayName}`}>Ask for a price</Link></div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
