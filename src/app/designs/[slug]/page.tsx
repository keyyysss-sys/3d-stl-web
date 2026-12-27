import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BRAND } from "@/config";
import { cx } from "@/lib/cx";
import { date, moneyShort, size } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { anybody, design, designs } from "@/server/public";
import { isSaved } from "@/server/saved";
import { Prose, Specs } from "@/ui/bits";
import { deliveryNote, DesignCard, fitOf, pictureOf } from "@/ui/design-card";
import { Block, Holding, Line, SheetHold } from "@/ui/hold";
import { IntoLinks } from "@/ui/name-tag";
import { PrintButton } from "@/ui/print-button";
import { RealSize } from "@/ui/real-size";
import { ReportForm } from "@/ui/report-form";
import { SaveButton } from "@/ui/save-button";
import { Track } from "@/ui/track";
import { Viewer } from "@/ui/viewer";

type Props = PageProps<"/designs/[slug]">;
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await design((await params).slug);
  if (!d) return { title: "Design not found" };
  const src = pictureOf(d);
  return { title: d.title, description: d.summary, openGraph: { siteName: BRAND.name, locale: "en_AU", type: "website", title: d.title, description: d.summary, ...(src && { images: [src] }) } };
}

export default function Page({ params }: Props) {
  return <Suspense fallback={<Coming />}><Listing params={params} /></Suspense>;
}

/** The picture's own shade is not known yet, so its half is plain. */
const SPLIT = "mx-auto grid max-w-[100rem] items-center lg:grid-cols-2", PICTURE = "relative aspect-square w-full lg:aspect-auto lg:h-[min(44rem,calc(100vh-7rem))]", BESIDE = "px-[clamp(1rem,4vw,3rem)] pb-10 lg:py-12 lg:pl-6";
const Coming = () => (
  <Holding>
    <div className="bg-bed">
      <div className={SPLIT}>
        <div className={PICTURE} />
        <div className={BESIDE}>
          <Line className="w-40 text-sm" /><Line n={2} className="mt-3 max-w-md text-3xl" /><Line n={2} className="mt-3 max-w-lg text-lg leading-snug" /><Line className="mt-3 w-40 text-sm" />
          <SheetHold className="mt-7 max-w-md p-6 sm:p-7"><div className="flex justify-between"><Line className="w-14" /><Line className="w-32 text-3xl" /></div><Line n={3} className="mt-1.5 mb-5 text-sm" /><Block className="h-13" /></SheetHold>
          <Line className="mt-3 w-28 py-2.5" />
        </div>
      </div>
    </div>
    <div className="wrap grid gap-x-16 gap-y-12 py-14 md:py-20 lg:grid-cols-[7fr_5fr]"><div><Line className="mb-4 w-72 text-2xl" /><Line n={5} className="prose" /></div><Block className="aspect-[5/4]" /></div>
  </Holding>
);

async function Listing({ params }: { params: Props["params"] }) {
  const d = await design((await params).slug);
  if (!d) notFound();
  const src = pictureOf(d), printable = d.allowsPaidPrinting && !!d.modelFileId, open = !!d.from || (await anybody()) === "open";
  return (
    <>
      <Track event="design_view" journey="design" />
      <section className="relative overflow-hidden" style={{ background: d.tint ?? "#d5d7d9" }}>
        <div className={SPLIT}>
          <div className={cx(PICTURE, "lg:[mask-image:linear-gradient(to_right,#000_78%,transparent)]")}>
            {src && <Image src={src} alt={d.title} fill priority quality={85} sizes="(min-width: 66rem) 50vw, 100vw" className={fitOf(d)} />}
          </div>
          <div className={BESIDE}>
            <p className="text-sm"><Link href="/designs" className="link">Designs</Link>, <Link href={`/designs?in=${d.categoryId}`} className="link">{d.categoryName}</Link></p>
            <h1 className="mt-3 text-3xl">{d.title}</h1>
            <p className="mt-3 max-w-lg text-lg leading-snug">{d.summary}</p>
            <p className="mt-3 text-sm">By {d.creatorUrl ? <a href={d.creatorUrl} className="link">{d.creatorName}</a> : d.creatorName}</p>
            <div className="sheet sheet-flush mt-7 max-w-md p-6 sm:p-7">
              {printable ? (
                <>
                  {d.from ? <p className="figures flex items-baseline justify-between gap-4"><span>From</span><span className="text-3xl font-extrabold tracking-tight">{moneyShort(d.from.cents)}</span></p> : <p className="text-lg font-bold">{open ? "Priced on the next page" : "Nobody can print this yet"}</p>}
                  <p className="mt-1.5 mb-5 text-sm text-ash">{d.from ? `The cheapest maker’s price for one. ${deliveryNote([d.from])} Next you choose the maker and see the full price.` : open ? "Next you see the maker, the material and the full price with delivery." : "Nobody is taking print orders right now. Go on if you like, and we keep looking for somebody who can."}</p>
                  <PrintButton designId={d.id} />
                </>
              ) : (
                <>
                  <p className="text-lg font-bold">{d.allowsPaidPrinting ? "This one lives on another site" : "This one cannot be sold as a print"}</p>
                  <p className="mt-1.5 mb-5 text-sm text-ash">{d.allowsPaidPrinting ? "Download the file there, then upload it here to have it printed." : `Its licence, ${d.licenceName}, does not allow anyone to charge for printing it.`}</p>
                  <div className="flex flex-wrap gap-3">{d.sourceUrl && <a href={d.sourceUrl} className="btn btn-plain">Open on {d.sourceName}</a>}{d.allowsPaidPrinting && <Link href="/upload" className="btn btn-plain">Upload the file</Link>}</div>
                </>
              )}
            </div>
            <Suspense fallback={<Block className="mt-3 h-11 w-28" />}><Saved id={d.id} /></Suspense>
          </div>
        </div>
        {d.imageNote && <p className="wrap pb-3 text-xs text-ink/75">{d.imageNote}</p>}
      </section>
      <div className="wrap grid gap-x-16 gap-y-12 py-14 md:py-20 lg:grid-cols-[7fr_5fr]">
        <div>
          <h2 className="mb-4 text-2xl">About this design</h2>
          <Prose text={d.description || d.summary} />
          {d.into.length > 0 && <p className="mt-6">Good for people into <IntoLinks ids={d.into} />.</p>}
          {d.part && <div className="mt-10 max-w-[38rem]"><h2 className="mb-4 text-2xl">How big is it?</h2><RealSize slug={d.slug} title={d.title} size={d.part.size} /></div>}
          <Suspense><ReportForm kind="design" id={d.id} className="mt-8" /></Suspense>
        </div>
        <div>
          {d.part?.meshId && <Viewer meshId={d.part.meshId} size={d.part.size} colour="#ffc800" className="aspect-[5/4] rounded-picture" label={`3D view of ${d.title}. Drag or use the arrow keys to turn it.`} />}
          <Specs className="mt-4" rows={[
            ...(d.part ? [["Size", size(...d.part.size)] as [string, string]] : []),
            ...(d.material ? [["Suggested material", d.material.name] as [string, string]] : []),
            ...(d.part && d.part.pieces > 1 ? [["Pieces", String(d.part.pieces)] as [string, string]] : []),
            ["Licence", <Link key="l" href={d.licenceUrl ?? `/licences#${d.licenceId}`} className="link">{d.licenceName}</Link>],
            ["Source", d.sourceUrl ? <a key="s" href={d.sourceUrl} className="link">{d.sourceName}</a> : d.sourceName],
            ["File", d.modelFileId ? (d.part?.meshId ? "Ready to print, and free to download" : "Ready to print") : "On the source site"],
            ...(d.publishedAt ? [["Listed", date(d.publishedAt)] as [string, string]] : []),
          ]} />
          {d.part?.meshId && d.modelFileId && d.licenceId !== "original" && <a href={`/api/files/${d.modelFileId}`} className="link mt-4 inline-block text-sm">Download the 3D file</a>}
          <p className="mt-4 text-sm text-ash">{d.licenceSummary}{d.requiresAttribution ? ` Credit: ${d.title} by ${d.creatorName}.` : ""}{d.resized && " We changed the size of the original so it can be printed."}</p>
        </div>
      </div>
      <Suspense><More categoryId={d.categoryId} not={d.id} name={d.categoryName} /></Suspense>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: d.title, description: d.summary, brand: { "@type": "Brand", name: BRAND.name }, ...(d.from && printable && { offers: { "@type": "AggregateOffer", priceCurrency: "AUD", lowPrice: (d.from.cents / 100).toFixed(2), offerCount: d.from.makers } }) }).replace(/</g, "\\u003c") }} />
    </>
  );
}

async function Saved({ id }: { id: string }) {
  return <SaveButton kind="design" id={id} saved={await isSaved(await getViewer(), { kind: "design", id })} className="mt-3" />;
}

async function More({ categoryId, not, name }: { categoryId: string; not: string; name: string }) {
  const same = (await designs({ categoryId, limit: 5 })).items.filter((x) => x.id !== not);
  const rest = same.length < 4 ? (await designs({ limit: 12 })).items.filter((x) => x.id !== not && !same.some((s) => s.id === x.id)) : [];
  const items = [...same, ...rest].slice(0, 4);
  if (!items.length) return null;
  return (
    <section className="wrap pb-20" aria-labelledby="more">
      <h2 id="more" className="border-t-2 border-ink pt-8 text-2xl">{same.length >= 2 ? `More in ${name.toLowerCase()}` : "Other designs"}</h2>
      <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-9 md:gap-x-6 lg:grid-cols-4">{items.map((x) => <DesignCard key={x.id} d={x} />)}</div>
    </section>
  );
}
