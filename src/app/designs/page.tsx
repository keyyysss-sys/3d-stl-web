import type { Metadata } from "next";
import Link from "@/ui/link";
import { Fragment, Suspense } from "react";
import { cx } from "@/lib/cx";
import { count } from "@/lib/format";
import { asTitle, HOBBIES, hobby } from "@/lib/hobbies";
import { whole } from "@/lib/typed";
import { categories, designs } from "@/server/public";
import { PageHead } from "@/ui/bits";
import { DesignCard, PricesNote } from "@/ui/design-card";
import { UploadButton } from "@/ui/drop";
import { Block, CardsHold, HeadHold, Holding, Line } from "@/ui/hold";
import { one, Searched } from "@/ui/searched";

export const metadata: Metadata = { title: "Designs to print", description: "Ready-made designs with a price on every one. Pick one and a maker near you prints it." };
const PER_PAGE = 24;

export default function Page({ searchParams }: PageProps<"/designs">) {
  return <Suspense fallback={<Coming />}><Catalogue params={searchParams} /></Suspense>;
}

const GRID = "grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 md:gap-x-6";
const Coming = () => (
  <Holding>
    <div className="wrap pb-20">
      <HeadHold wide="w-96" aside={<Block className="h-13 w-full sm:w-[25rem]" />} />
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[13rem_1fr]">
        <div className="flex gap-5 overflow-hidden border-t-2 border-ink pt-3 lg:block lg:pt-0">{["w-24", "w-32", "w-36", "w-28", "w-20", "w-36", "w-32", "w-28"].map((w, i) => <Line key={i} className={cx("shrink-0 py-1.5 lg:border-b lg:border-line lg:py-2.5", w, "lg:w-full")} />)}</div>
        <div><Line className="mb-5 w-[28rem] max-w-full text-sm" /><CardsHold n={6} className={GRID} /></div>
      </div>
    </div>
  </Holding>
);

async function Catalogue({ params }: { params: PageProps<"/designs">["searchParams"] }) {
  const p = await params;
  const asked = one(p.q), words = one(p.words) ?? asked, at = whole(one(p.page), 1, 500);
  const cats = await categories();
  const cat = cats.find((c) => c.id === one(p.in)), into = hobby(one(p.into));
  const read = (n: number) => designs({ q: words, categoryId: cat?.id, into: into?.id, limit: PER_PAGE, offset: (n - 1) * PER_PAGE });
  // Past the end they get the last page.
  const first = await read(at), page = Math.min(at, Math.max(1, Math.ceil(first.total / PER_PAGE))), { items, total } = page === at ? first : await read(page);
  const to = (x: Record<string, string | null>) => {
    const s = new URLSearchParams(Object.entries({ q: asked, words: words === asked ? null : words, in: cat?.id ?? null, into: into?.id ?? null, page: null, ...x }).filter((e): e is [string, string] => !!e[1]));
    return s.size ? `/designs?${s}` : "/designs";
  };
  const all = cats.reduce((n, c) => n + c.n, 0);
  return (
    <>
      {asked && <Searched q={asked} here="designs" />}
      <div className="wrap">
        <PageHead title={into && !words && !cat ? `For people into ${into.name}` : cat?.name ?? (words ? "What we found" : "Designs to print")} aside={
          <form action="/designs" role="search" className="flex w-full gap-2 sm:w-auto">
            {cat && <input type="hidden" name="in" value={cat.id} />}
            {into && <input type="hidden" name="into" value={into.id} />}
            <label htmlFor="find" className="sr-only">Search designs</label>
            <input id="find" name="q" defaultValue={words ?? ""} placeholder="Search designs" className="input min-w-0 sm:w-72" />
            <button className="btn btn-plain">Search</button>
          </form>
        }>{into && !words && !cat ? into.makes : cat?.blurb ?? "Choose one, see the full price, and a maker near you prints it."}</PageHead>
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[13rem_1fr]">
          <nav aria-label="Categories" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
            <ul className="flex gap-5 border-t-2 border-ink pt-3 whitespace-nowrap lg:block lg:pt-0 lg:whitespace-normal">
              {[{ id: null, name: "Everything", n: all }, ...cats.filter((c) => c.n > 0)].map((c) => {
                const on = (cat?.id ?? null) === c.id;
                return <li key={c.name} className="lg:border-b lg:border-line"><Link href={to({ in: c.id })} aria-current={on ? "true" : undefined} className={cx("flex items-baseline justify-between gap-2 py-2.5 max-lg:border-b-[3px] max-lg:py-1.5 lg:hover:underline", on ? "font-extrabold max-lg:border-ink" : "max-lg:border-transparent")}><span>{c.name}</span>{!into && <span className="figures text-sm text-ash">{c.n}</span>}</Link></li>;
              })}
            </ul>
          </nav>
          <div>
            {into && <p className="mb-4 flex flex-wrap items-baseline gap-x-5 gap-y-1"><b>Only designs for people into {into.name}</b><Link href={to({ into: null })} className="link text-sm">Show all designs</Link></p>}
            <PricesNote items={items} className="mb-5" />
            {/* For readers that jump from heading to heading: every design is one below this. */}
            <h2 className="sr-only">Designs</h2>
            {items.length ? (
              <ul className={GRID}>{items.map((d, i) => <li key={d.id} className="flex"><DesignCard d={d} className="w-full" priority={i < 3} sizes="(min-width: 66rem) 24vw, (min-width: 52rem) 33vw, 50vw" /></li>)}</ul>
            ) : (
              <div className="border-y-2 border-ink py-10">
                <h2 className="text-xl">{words ? `Nothing here matches “${words}” yet` : into ? `Nothing here for ${into.name} yet` : "Nothing in this category yet"}</h2>
                <p className="mt-2 max-w-prose text-ash">Tell a designer what you need and they will draw it for you, or upload a file you found somewhere else.</p>
                <div className="mt-6 flex flex-wrap gap-3"><Link href={`/brief${words ? `?q=${encodeURIComponent(words)}` : ""}`} className="btn btn-go">Have it designed</Link><Link href="/upload" className="btn btn-plain">Upload a file</Link></div>
              </div>
            )}
            {total > PER_PAGE && (
              <nav aria-label="Pages" className="mt-12 flex items-center justify-between border-t-2 border-ink pt-5">
                {page > 1 ? <Link className="link font-bold" href={to({ page: String(page - 1) })}>Previous page</Link> : <span />}
                <span className="figures text-sm text-ash">Page {page} of {Math.ceil(total / PER_PAGE)}</span>
                {page * PER_PAGE < total ? <Link className="link font-bold" href={to({ page: String(page + 1) })}>Next page</Link> : <span />}
              </nav>
            )}
            <p className="figures mt-10 text-sm text-ash">{count(total, "design")}</p>
          </div>
        </div>
        <Hobbies now={into?.id} />
        <Elsewhere />
      </div>
    </>
  );
}

/** The other way in: by what people like doing, not by what the thing is. */
function Hobbies({ now }: { now?: string }) {
  return (
    <nav aria-labelledby="hobbies" className="mt-16 border-t-2 border-ink pt-10">
      <h2 id="hobbies" className="text-2xl">What are you into?</h2>
      <p className="mt-4 max-w-4xl text-xl leading-relaxed font-bold">{HOBBIES.filter((h) => h.id !== now).map((h, i, all) => <Fragment key={h.id}><Link href={`/into/${h.id}`} className="link">{i ? h.name : asTitle(h)}</Link>{i < all.length - 1 && ", "}</Fragment>)}</p>
    </nav>
  );
}

/** Some libraries do not allow other sites to list their designs. We say so and make the next step easy. */
function Elsewhere() {
  return (
    <section className="mt-14 mb-20 grid gap-x-14 gap-y-6 border-t-2 border-ink pt-10 md:grid-cols-[5fr_6fr]" aria-labelledby="elsewhere">
      <h2 id="elsewhere" className="text-2xl">Found a design on another site?</h2>
      <div>
        <p className="prose"><a className="link" href="https://makerworld.com/">MakerWorld</a>, <a className="link" href="https://www.printables.com/">Printables</a> and <a className="link" href="https://www.thingiverse.com/">Thingiverse</a> hold millions of designs. We do not copy them here, because their rules do not allow it. If the design’s own licence lets you have it printed, download the file and upload it to get a price.</p>
        <div className="mt-6"><UploadButton className="btn btn-plain" idleOnly={<p className="mt-3 text-sm text-ash">STL, 3MF, OBJ or STEP. <Link href="/licences" className="link">What the licences mean</Link></p>}>Upload a 3D file</UploadButton></div>
      </div>
    </section>
  );
}
