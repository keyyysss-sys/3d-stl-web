import type { Metadata } from "next";
import { io } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { count, date, moneyShort } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { designer } from "@/server/public";
import { isSaved } from "@/server/saved";
import { DemoTag, Notice, Prose, Rating, Specs, Studies } from "@/ui/bits";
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
  return <Suspense fallback={<div className="wrap py-14"><div className="hold h-[70vh]" /></div>}><Profile {...p} /></Suspense>;
}

async function Profile({ params }: PageProps<"/designers/[slug]">) {
  const { slug } = await params;
  await io();
  const d = await designer(slug);
  if (!d) notFound();
  const saved = await isSaved((await getViewer()).userId, { kind: "designer", id: d.id });
  const seen = d.portfolio.filter((w) => w.imagePath || w.imageFileId), linked = d.portfolio.filter((w) => !w.imagePath && !w.imageFileId);
  // With three or more, the second and third stack beside the first.
  const beside = seen.length > 2, ask = `/brief?ask=${d.id}`;
  return (
    <div className="wrap pb-24">
      <header className="grid items-end gap-x-14 gap-y-6 pt-10 pb-9 md:pt-14 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div>
          <p className="text-lg"><Link href="/designers" className="link">All designers</Link></p>
          <h1 className="mt-3 text-4xl break-words">{d.displayName}</h1>
          <p className="mt-4 max-w-2xl font-text text-2xl leading-snug">{d.headline}</p>
          {d.student && <p className="mt-4"><Studies s={d.student} /></p>}
        </div>
        <div>
          <p className="mb-3">{AVAILABLE[d.availability]}. {d.suburb}, {d.state}. {d.isDemo && <DemoTag />}</p>
          <Link href={ask} className="btn btn-go w-full">Ask {d.displayName} for a price</Link>
          <SaveButton kind="designer" id={d.id} saved={saved} className="mt-1 text-sm" />
        </div>
      </header>
      {d.isDemo && <Notice className="mb-6">This designer is made up, so you can try the site before real people join. Their portfolio pictures are renders of our own designs.</Notice>}
      {seen.length > 0 && (
        <section aria-label="Work">
          <ul className="grid gap-x-4 gap-y-9 sm:grid-cols-2 md:gap-x-6 lg:grid-cols-6">
            {seen.map((w, i) => (
              <li key={w.id} className={cx(i === 0 ? "sm:col-span-2 lg:col-span-4" : "lg:col-span-2", i === 0 && beside && "lg:row-span-2 lg:flex lg:flex-col")}>
                <div className={cx("relative overflow-hidden rounded-picture bg-bed", i > 0 ? "aspect-[4/3]" : beside ? "aspect-[3/2] lg:aspect-auto lg:flex-1" : "aspect-[3/2] lg:aspect-[16/11]")}><Image src={w.imagePath ?? `/api/files/${w.imageFileId}`} alt={w.title} fill priority={i === 0} sizes={i ? "(min-width: 66rem) 30vw, 50vw" : "(min-width: 66rem) 62vw, 100vw"} className="object-cover" /></div>
                <h2 className="mt-3 text-base">{w.externalUrl ? <a className="hover:underline" href={w.externalUrl} rel="nofollow noreferrer ugc">{w.title}</a> : w.title}</h2>
                {w.description && <p className="mt-0.5 max-w-prose text-sm text-ash">{w.description}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-16 grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid gap-12">
          {d.services.length > 0 && (
            <section aria-labelledby="services">
              <h2 id="services" className="border-t-2 border-ink pt-5 text-xl">What they offer</h2>
              <ul>
                {d.services.map((s) => (
                  <li key={s.id} className="grid grid-cols-[1fr_auto] gap-x-8 gap-y-1 border-b border-line py-5">
                    <h3 className="text-lg">{s.title}</h3>
                    <p className="figures text-right text-lg font-bold">{moneyShort(s.priceCents)}{s.pricing === "hourly" && <span className="text-sm font-normal text-ash"> an hour</span>}</p>
                    <p className="max-w-prose text-ash">{s.description}</p>
                    <div className="text-right text-sm"><p className="figures text-ash">{count(s.deliveryDays, "day")}</p><Link className="link font-bold" href={`${ask}&service=${s.id}`}>Ask for this</Link></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {d.bio && <section aria-labelledby="about"><h2 id="about" className="border-t-2 border-ink pt-5 text-xl">About</h2><Prose className="mt-4" text={d.bio} /></section>}
          <section aria-labelledby="reviews">
            <h2 id="reviews" className="border-t-2 border-ink pt-5 text-xl">Reviews</h2>
            {d.reviews.length ? <ul className="mt-5 grid gap-7">{d.reviews.map((r) => <li key={r.id}><p><b className="figures">{r.rating} out of 5</b> <span className="text-sm text-ash">{r.author}, {date(r.at)}</span></p>{r.body && <p className="mt-1 font-text text-lg leading-snug">{r.body}</p>}<ReportForm kind="review" id={r.id} className="mt-1.5" /></li>)}</ul> : <p className="mt-3 max-w-prose text-ash">None yet. Only people who have hired them here can leave one.</p>}
          </section>
        </div>
        <aside className="lg:border-l lg:border-line lg:pl-10">
          <Specs rows={[
            ...(d.company ? [["Company", d.company] as [string, string]] : []), ["Works on", d.specs.map((s) => s.name).join(", ")],
            ...(d.student ? [["School email", `Confirmed at ${d.student.domain}`] as [string, string]] : []),
            ["Uses", d.software.join(", ") || "Not listed"], ...(d.yearsExperience ? [["Experience", count(d.yearsExperience, "year")] as [string, string]] : []),
            ["Smallest project", moneyShort(d.minimumProjectCents)], ...(d.hourlyRateCents ? [["Hourly rate", moneyShort(d.hourlyRateCents)] as [string, string]] : []),
            ...(d.finished ? [["Finished here", count(d.finished, "project")] as [string, string]] : []), ["Rating", <Rating key="r" sum={d.ratingSum} count={d.ratingCount} />],
          ]} />
          {(d.links.length > 0 || linked.length > 0) && (
            <div className="mt-7"><h2 className="text-base">Elsewhere</h2><ul className="mt-2 grid gap-1.5 text-sm">{d.links.map((l) => <li key={l.url}><a className="link break-words" href={l.url} rel="nofollow noreferrer ugc">{l.label}</a></li>)}{linked.map((w) => w.externalUrl && <li key={w.id}><a className="link" href={w.externalUrl} rel="nofollow noreferrer ugc">{w.title}</a></li>)}</ul><p className="mt-2 text-xs text-ash">Links they added themselves. We do not check other sites.</p></div>
          )}
        </aside>
      </div>
    </div>
  );
}
