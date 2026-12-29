import type { Metadata } from "next";
import { io } from "next/cache";
import Image from "next/image";
import Link from "@/ui/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { count, date, moneyShort } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { designer } from "@/server/public";
import { isSaved } from "@/server/saved";
import { Notice, Prose, Rating, Specs, Studies } from "@/ui/bits";
import { Block, Holding, Line, LinesHold, Paper, TagHold } from "@/ui/hold";
import { MatBand } from "@/ui/mat";
import { IntoLinks, NameTag } from "@/ui/name-tag";
import { designerTag } from "@/ui/people";
import { ReportForm } from "@/ui/report-form";
import { SaveButton } from "@/ui/save-button";
import { AVAILABLE } from "@/ui/words";

export async function generateMetadata({ params }: PageProps<"/designers/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await io();
  const d = await designer(slug);
  return d ? { title: d.displayName, description: d.headline, robots: d.isDemo ? { index: false } : undefined } : { title: "Designer not found" };
}

export default function Page(p: PageProps<"/designers/[slug]">) {
  return <Suspense fallback={<Coming />}><Profile {...p} /></Suspense>;
}

const Coming = () => (
  <Holding>
    <MatBand className="pt-[calc(var(--cm)*0.8)] pb-[calc(var(--cm)*2)]">
      <Line className="w-40 pt-5 text-sm" />
      <div className="grid items-start gap-[calc(var(--cm)*1.5)] pt-4 lg:grid-cols-[calc(var(--cm)*18)_minmax(0,1fr)]">
        <div><TagHold big /><Paper className="mt-[var(--cm)] p-6"><Line n={2} className="font-text text-xl leading-snug" /><Line n={2} className="mt-3 mb-5 text-sm" /><Block className="h-13" /><Line className="mt-1 w-28 py-2.5 text-sm" /></Paper></div>
        <div className="grid grid-cols-2 gap-[var(--cm)] sm:grid-cols-3">{[0, 1, 2].map((i) => <Paper key={i} className={cx("flex flex-col p-2", !i && "col-span-2 sm:row-span-2")}><Block className={i ? "aspect-square" : "aspect-[5/4] sm:aspect-auto sm:flex-1"} /><div className="px-1 pt-2 pb-1"><Line className="w-3/4 text-sm leading-snug" /><Line className="text-xs" /></div></Paper>)}</div>
      </div>
    </MatBand>
    <div className="wrap grid gap-x-14 gap-y-12 pt-14 pb-24 lg:grid-cols-[minmax(0,1fr)_24rem]"><div className="border-t-2 border-ink pt-5"><Line className="w-56 text-2xl" /><Line n={4} className="mt-5" /></div><LinesHold n={6} className="lg:pl-10" /></div>
  </Holding>
);

async function Profile({ params }: PageProps<"/designers/[slug]">) {
  const { slug } = await params;
  await io();
  const d = await designer(slug);
  if (!d) notFound();
  const saved = await isSaved(await getViewer(), { kind: "designer", id: d.id });
  const seen = d.portfolio.filter((w) => w.imagePath || w.imageFileId), linked = d.portfolio.filter((w) => !w.imagePath && !w.imageFileId);
  const ask = `/brief?ask=${d.id}`, onMat = seen.slice(0, 3), rest = seen.slice(3), beside = onMat.length > 2;
  return (
    <>
      <MatBand mat={d.mat} className="pt-[calc(var(--cm)*0.8)] pb-[calc(var(--cm)*2)]">
        <p className="pt-5 text-sm"><Link href="/designers" className="link bg-mat py-1">Everyone who designs</Link></p>
        <div className="grid items-start gap-[calc(var(--cm)*1.5)] pt-4 lg:grid-cols-[calc(var(--cm)*18)_minmax(0,1fr)]">
          <div>
            <NameTag big as="h1" tag={designerTag(d)} />
            <div className="lying mt-[var(--cm)] rounded-picture bg-paper p-6 text-ink">
              <p className="font-text text-xl leading-snug">{d.headline}</p>
              {d.student && <p className="mt-3 text-sm"><Studies s={d.student} /></p>}
              <p className={cx("mb-5 text-sm text-ash", d.student ? "mt-0.5" : "mt-3")}>{AVAILABLE[d.availability]}. <Rating sum={d.ratingSum} count={d.ratingCount} /></p>
              <Link href={ask} className="btn btn-go w-full">Ask {d.displayName} for a price</Link>
              <SaveButton kind="designer" id={d.id} saved={saved} className="mt-1 text-sm" />
            </div>
          </div>
          {onMat.length > 0 && (
            <div><h2 className="sr-only">Their work</h2><ul className={cx("grid gap-[var(--cm)]", beside ? "grid-cols-2 sm:grid-cols-3" : onMat.length === 2 ? "sm:grid-cols-2" : "")}>
              {onMat.map((w, i) => (
                <li key={w.id} className={cx("lying flex flex-col rounded-picture bg-paper p-2 text-ink", i === 0 && beside && "col-span-2 sm:row-span-2")}>
                  <div className={cx("relative overflow-hidden rounded-[2px] bg-bed", i === 0 ? (beside ? "aspect-[5/4] sm:aspect-auto sm:flex-1" : "aspect-[5/4]") : "aspect-square")}><Image src={w.imagePath ?? `/api/files/${w.imageFileId}`} alt={w.title} fill priority={i === 0} sizes={i || !beside ? "(min-width: 66rem) 22vw, 50vw" : "(min-width: 66rem) 42vw, 100vw"} className="object-cover" /></div>
                  <Caption w={w} />
                </li>
              ))}
            </ul></div>
          )}
        </div>
      </MatBand>
      <div className="wrap pb-24">
      {d.isDemo && <Notice className="mt-10 max-w-3xl">This designer is made up, so you can try the site before real people join. Their portfolio pictures are renders of our own designs.</Notice>}
      {rest.length > 0 && (
        <section aria-labelledby="more" className="pt-14">
          <h2 id="more" className="text-2xl">More of their work</h2>
          <ul className="mt-6 grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">{rest.map((w) => <li key={w.id}><div className="relative aspect-[4/3] overflow-hidden rounded-picture bg-bed"><Image src={w.imagePath ?? `/api/files/${w.imageFileId}`} alt={w.title} fill sizes="(min-width: 66rem) 30vw, 50vw" className="object-cover" /></div><Caption w={w} /></li>)}</ul>
        </section>
      )}
      <div className="mt-14 grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid gap-12">
          {d.services.length > 0 && (
            <section aria-labelledby="services">
              <h2 id="services" className="border-t-2 border-ink pt-5 text-2xl">What they offer</h2>
              <ul>
                {d.services.map((s) => (
                  <li key={s.id} className="grid grid-cols-[1fr_auto] gap-x-8 gap-y-1 border-b border-line py-5">
                    <h3 className="text-lg">{s.title}</h3>
                    <p className="figures text-right text-lg font-bold">{moneyShort(s.priceCents)}{s.pricing === "hourly" && <span className="text-sm font-normal text-ash"> an hour</span>}</p>
                    <p className="max-w-prose text-ash">{s.description}</p>
                    <div className="text-right text-sm"><p className="figures text-ash">{count(s.deliveryDays, "day")}</p><Link className="link font-bold" href={`${ask}&service=${s.id}`}>Ask for this<span className="sr-only">: {s.title}</span></Link></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {d.bio && <section aria-labelledby="about"><h2 id="about" className="border-t-2 border-ink pt-5 text-2xl">About {d.displayName}</h2><Prose className="mt-4 text-xl" text={d.bio} />{d.into.length > 0 && <p className="mt-5">See what there is for <IntoLinks ids={d.into} />.</p>}</section>}
          <section aria-labelledby="reviews">
            <h2 id="reviews" className="border-t-2 border-ink pt-5 text-2xl">Reviews</h2>
            {d.reviews.length ? <ul className="mt-5 grid gap-7">{d.reviews.map((r) => <li key={r.id}><p><b className="figures">{r.rating} out of 5</b> <span className="text-sm text-ash">{r.author}, {date(r.at)}</span></p>{r.body && <p className="mt-1 font-text text-lg leading-snug">{r.body}</p>}<ReportForm kind="review" id={r.id} className="mt-1.5" /></li>)}</ul> : <p className="mt-3 max-w-prose text-ash">None yet. Only people who have hired them here can leave one.</p>}
          </section>
        </div>
        <aside className="lg:border-l lg:border-line lg:pl-10">
          <Specs rows={[
            ...(d.company ? [["Company", d.company] as [string, string]] : []), ["Works on", d.specs.map((s) => s.name).join(", ")],
            ...(d.student ? [["School email", `Confirmed at ${d.student.domain}`] as [string, string]] : []),
            ["Uses", d.software.join(", ") || "Not listed"], ...(d.yearsExperience ? [["Experience", count(d.yearsExperience, "year")] as [string, string]] : []),
            ["Smallest project", moneyShort(d.minimumProjectCents)], ...(d.hourlyRateCents ? [["Hourly rate", moneyShort(d.hourlyRateCents)] as [string, string]] : []),
            ...(d.finished ? [["Finished here", `${count(d.finished, "project")} for ${count(d.helped, "person", "people")}`] as [string, string]] : []), ["Rating", <Rating key="r" sum={d.ratingSum} count={d.ratingCount} />],
          ]} />
          {(d.links.length > 0 || linked.length > 0) && (
            <div className="mt-7"><h2 className="text-base">Elsewhere</h2><ul className="mt-2 grid gap-1.5 text-sm">{d.links.map((l) => <li key={l.url}><a className="link break-words" href={l.url} rel="nofollow noreferrer ugc">{l.label}</a></li>)}{linked.map((w) => w.externalUrl && <li key={w.id}><a className="link" href={w.externalUrl} rel="nofollow noreferrer ugc">{w.title}</a></li>)}</ul><p className="mt-2 text-xs text-ash">Links they added themselves. We do not check other sites.</p></div>
          )}
        </aside>
      </div>
    </div>
    </>
  );
}

function Caption({ w }: { w: { title: string; description: string; externalUrl: string | null } }) {
  return <div className="px-1 pt-2 pb-1"><h3 className="text-sm leading-snug">{w.externalUrl ? <a className="hover:underline" href={w.externalUrl} rel="nofollow noreferrer ugc">{w.title}</a> : w.title}</h3>{w.description && <p className="mt-0.5 text-xs text-ash">{w.description}</p>}</div>;
}
