import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { count, moneyShort } from "@/lib/format";
import { designers, specialisations } from "@/server/public";
import { DemoTag, PageHead, Rating } from "@/ui/bits";
import { one, Searched } from "@/ui/searched";
import { AVAILABLE } from "@/ui/words";

export const metadata: Metadata = { title: "Find a designer", description: "Designers and engineers who can draw, fix or rebuild a part and hand it to a printer near you." };

export default function Page({ searchParams }: PageProps<"/designers">) {
  return <Suspense fallback={<div className="wrap py-14"><div className="hold h-[70vh]" /></div>}><Directory params={searchParams} /></Suspense>;
}

async function Directory({ params }: { params: PageProps<"/designers">["searchParams"] }) {
  const p = await params, q = one(p.q), kinds = await specialisations();
  const kind = kinds.find((k) => k.id === one(p.for)) ?? null;
  const list = await designers({ specialisationId: kind?.id, limit: 60 });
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
        {list.length ? (
          <ul>
            {list.map((d, row) => {
              const work = d.portfolio.filter((w) => w.imagePath || w.imageFileId).slice(0, 4);
              return (
                <li key={d.id} className="mt-12">
                  {work.length > 0 && (
                    <Link href={`/designers/${d.slug}`} tabIndex={-1} aria-hidden className={cx("grid h-52 gap-2 sm:h-72 md:h-[22rem]", work.length > 3 ? "grid-cols-[2fr_1fr] md:grid-cols-[2.2fr_1fr_1fr_1fr]" : work.length === 3 ? "grid-cols-[2fr_1fr] md:grid-cols-[2fr_1fr_1fr]" : work.length === 2 ? "grid-cols-[2fr_1fr]" : "")}>
                      {work.map((w, i) => <span key={w.id} className={cx("relative overflow-hidden rounded-picture bg-bed", i > 1 && "hidden md:block")}><Image src={w.imagePath ?? `/api/files/${w.imageFileId}`} alt="" fill priority={row === 0 && i < 2} sizes={i ? "(min-width: 52rem) 20vw, 33vw" : "(min-width: 52rem) 45vw, 66vw"} className="object-cover" /></span>)}
                    </Link>
                  )}
                  <div className="grid gap-x-10 gap-y-4 pt-5 md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_auto]">
                    <div>
                      <h2 className="text-2xl"><Link href={`/designers/${d.slug}`} className="hover:underline">{d.displayName}</Link>{d.isDemo && <span className="ml-2 align-middle"><DemoTag /></span>}</h2>
                      <p className="mt-1.5 font-text text-xl leading-snug">{d.headline}</p>
                    </div>
                    <div className="text-sm">
                      <p>{d.suburb}, {d.state}. {AVAILABLE[d.availability]}.</p>
                      <p className="mt-1 text-ash">{d.specs.map((s) => s.name).join(", ")}</p>
                      <p className="mt-1 text-ash"><Rating sum={d.ratingSum} count={d.ratingCount} /></p>
                    </div>
                    <div className="flex items-center justify-between gap-5 md:block md:text-right">
                      <p className="figures">Projects from <b className="text-lg">{moneyShort(d.minimumProjectCents)}</b></p>
                      <Link href={brief(d.id)} className="btn btn-sm btn-plain md:mt-3">Ask for a price</Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-8 border-y-2 border-ink py-10"><h2 className="text-xl">{kind ? `Nobody is offering ${kind.name.toLowerCase()} right now` : "No designers are taking work yet"}</h2><p className="mt-2 max-w-prose text-ash">Write your brief anyway. It stays saved, and you can send it as soon as someone suitable joins.</p><div className="mt-6 flex flex-wrap gap-3"><Link href={brief()} className="btn btn-plain">Write a brief</Link>{kind && <Link href="/designers" className="btn btn-plain">See everyone</Link>}</div></div>
        )}
        <section className="mt-20 flex flex-wrap items-center justify-between gap-6 border-t-2 border-ink pt-8"><div><h2 className="text-xl">Are you a designer or engineer?</h2><p className="mt-1 text-ash">{list.length ? `${count(list.length, "person", "people")} listed here. ` : ""}Bring your own portfolio, set your own prices.</p></div><Link href="/offer-design" className="btn btn-plain">Offer design services</Link></section>
      </div>
    </>
  );
}
