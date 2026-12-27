import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { decideDesign, feature, resizeDesign, switchSource, syncSource } from "@/app/actions/staff";
import { cx } from "@/lib/cx";
import { count, money, size, when } from "@/lib/format";
import { DESIGN_VIEWS, findDesigns, sourcesHealth, type DesignRow, type DesignViewName } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { fromPrices, type FromPrice } from "@/server/catalogue/prices";
import { Status } from "@/ui/bits";
import { KeepFresh } from "@/ui/keep-fresh";
import { one } from "@/ui/searched";
import { Act } from "../act";
import { Actions, Find, None, pageOf, Pages, stillGoing, Title, viewOf, Views } from "../parts";

export const metadata: Metadata = { title: "Designs" };
export default function Page(p: PageProps<"/admin/designs">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Designs {...p} /></Suspense>;
}
const NOTHING: Record<DesignViewName, string> = { pending_review: "Nothing is waiting to be checked.", published: "No designs are listed.", featured: "No designs are on the homepage.", hidden: "Nothing has been taken down." };

async function Designs({ searchParams }: PageProps<"/admin/designs">) {
  const { user } = await requireStaff();
  const s = await searchParams, view = viewOf(DESIGN_VIEWS, one(s.show), "pending_review"), q = one(s.q, 80), source = one(s.from, 40), page = pageOf(one(s.page));
  const [{ rows, more }, sources] = await Promise.all([findDesigns({ view, q, source, page }), sourcesHealth()]);
  const prices = await fromPrices(rows.filter((d) => d.status === "published").map((d) => d.id));
  return (
    <>
      <Title aside={<Find base="/admin/designs" q={q} label="Name, creator or words" show={view} />}>Designs</Title>
      <Views label="Designs to show" base="/admin/designs" views={DESIGN_VIEWS} at={view} keep={{ q, from: source }} />
      {view === "pending_review" && <p className="mt-2 mb-4 max-w-prose text-sm">Before you list one, check that the picture is of this part, the licence allows paid printing, the source link opens, and it is not on the list of <Link href="/prohibited" className="link">things we will not print</Link>.</p>}
      {view === "featured" && <p className="mt-2 mb-4 max-w-prose text-sm">Position 1 is the large one. The homepage shows the first seven.</p>}
      {rows.some((d) => d.reading === "queued" || d.reading === "running") && <KeepFresh />}
      {rows.length ? <ul className="mt-4 border-t-2 border-ink">{rows.map((d) => <Design key={d.id} d={d} view={view} price={prices[d.id]} />)}</ul> : <None>{q ? "No design matches that." : NOTHING[view]}</None>}
      <Pages page={page} more={more} to={(n) => `/admin/designs?${new URLSearchParams({ show: view, ...(q && { q }), ...(source && { from: source }), page: String(n) })}`} />

      <section id="sources" aria-labelledby="h-sources" className="mt-16 scroll-mt-6">
        <h2 id="h-sources" className="text-xl">Where designs come from</h2>
        <p className="mt-1 mb-4 max-w-prose text-sm text-ash">We only copy designs from a place whose terms allow it. The others are linked to, never imported.</p>
        <ul className="border-t-2 border-ink">
          {sources.map((x) => (
            <li key={x.id} className="grid gap-x-10 gap-y-3 border-b border-line py-5 text-sm md:grid-cols-[1fr_20rem]">
              <div>
                <h3 className="flex flex-wrap items-center gap-3 text-base">{x.name}<Status tone={x.kind === "link_only" ? "wait" : x.enabled ? "on" : "off"}>{x.kind === "link_only" ? "Links only" : x.enabled ? "On" : "Off"}</Status></h3>
                <p className="mt-1 max-w-prose">{x.permission}</p>
                <p className="mt-1">{x.termsUrl && <a href={x.termsUrl} target="_blank" rel="noreferrer noopener" className="link">Read their terms</a>}</p>
                {x.kind !== "link_only" && <p className="mt-1"><Link className="link" href={`/admin/designs?show=published&from=${x.id}`}>{x.listed} listed</Link>, <Link className="link" href={`/admin/designs?show=pending_review&from=${x.id}`}>{x.waiting} to check</Link></p>}
                {x.syncEveryHours && (
                  <Actions>
                    {x.enabled && <Act action={syncSource} send={{ source: x.id }} label="Check for new ones now" busy="Starting" />}
                    {user.role === "admin" && <Act action={switchSource} send={{ source: x.id, enabled: x.enabled ? "0" : "1" }} label={x.enabled ? "Stop importing" : "Start importing"} busy="Saving" look="quiet" />}
                  </Actions>
                )}
              </div>
              {x.syncEveryHours && (
                <div>
                  <h4 className="font-bold">Last checks</h4>
                  {x.runs.length ? <ul>{x.runs.map((r) => <li key={r.id} className="mt-2"><span className="figures">{when(r.started_at)}</span><span className="block text-ash">{r.status === "failed" ? <span className="text-stop">Failed: {r.error}</span> : r.status === "running" ? "Running now" : `${count(Number(r.seen), "file")} looked at, ${r.created} new, ${r.updated} changed, ${r.duplicates} already here, ${r.skipped} not suitable`}</span></li>)}</ul> : <p className="text-ash">It has not run yet. It runs every {x.syncEveryHours} hours.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Design({ d, view, price }: { d: DesignRow; view: DesignViewName; price?: FromPrice }) {
  const src = d.imagePath ?? (d.imageFileId ? `/api/files/${d.imageFileId}` : null), ready = d.reading === "ready", wrong = (d.issues ?? []).filter((i) => i.severity === "blocking" || i.code === "tiny"), listable = ready && d.sold && !!src && !wrong.length;
  // Our own designs are drawn to fit something, and a creator's size is theirs to change.
  const longest = ready ? Math.max(d.x!, d.y!, d.z!) : 0, canResize = ready && !d.creatorId && !d.licenceId.endsWith("-nd") && d.licenceId !== "original" && d.status !== "hidden";
  return (
    <li className="grid grid-cols-[6.5rem_1fr] gap-x-5 gap-y-3 border-b border-line py-5 text-sm sm:grid-cols-[9rem_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element -- may be a private upload that has not been approved */}
      {src ? <img src={src} alt={`${d.title}, as it will be shown`} loading="lazy" className="aspect-square w-full rounded-picture bg-bed object-contain" /> : <span className="grid aspect-square place-items-center rounded-picture bg-desk p-2 text-center text-ash">No picture yet</span>}
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1"><h2 className="text-base">{d.status === "published" ? <Link href={`/designs/${d.slug}`} className="link">{d.title}</Link> : d.title}</h2>{d.rank !== null && d.status === "published" && <Status tone="on">Homepage {d.rank}</Status>}{d.reports > 0 && <Status tone="problem">Reported</Status>}</div>
        <p className="mt-0.5 max-w-prose">{d.summary}</p>
        <dl className="mt-2 grid gap-x-8 gap-y-1 md:grid-cols-2">
          <Fact k="From">{d.creatorId ? <Link className="link" href={`/admin/people/${d.creatorId}`}>{d.creator}</Link> : d.creator}, {d.source}</Fact>
          <Fact k="Licence">{d.licence}{!d.sold && <b className="text-stop">, which does not allow paid printing</b>}</Fact>
          <Fact k="Category">{d.category}</Fact>
          <Fact k="File">{ready ? <a className="link" href={`/api/files/${d.fileId}`}>{size(d.x!, d.y!, d.z!)}</a> : d.reading === "failed" ? <b className="text-stop">Could not be read. {d.readError}</b> : "Still being read"}{d.resized && ", resized by us"}</Fact>
          {d.sourceUrl && <Fact k="Link"><a className="link break-all" href={d.sourceUrl} target="_blank" rel="noreferrer noopener nofollow">{URL.parse(d.sourceUrl)?.hostname ?? d.sourceUrl}</a></Fact>}
          {d.status === "published" && <Fact k="Price">{price ? `from ${money(price.cents)}, ${count(price.makers, "maker")}` : <b>None to show. Nobody taking orders can print it as listed, or it is still being worked out.</b>}</Fact>}
          {d.printed > 0 && <Fact k="Printed">{count(d.printed, "time")}</Fact>}
        </dl>
        {d.status === "hidden" && d.unposted > 0 && <p className="mt-2 max-w-prose"><b>{stillGoing(d.unposted)}</b> <Link className="link" href={`/admin/orders?q=${encodeURIComponent(d.title)}`}>See {d.unposted === 1 ? "it" : "them"}</Link></p>}
        {d.issues?.map((i) => <p key={i.code} className={cx("mt-2 max-w-prose", (i.severity === "blocking" || i.code === "tiny") ? "font-bold text-stop" : "text-ash")}>{i.message}</p>)}
        <Actions>
          {d.status !== "published" && (listable ? <Act action={decideDesign} send={{ id: d.id, decision: "approve" }} label={view === "hidden" ? "List it again" : "List it"} busy="Listing" /> : <span className="text-ash">{!d.sold ? "It cannot be listed under this licence." : !ready ? "It can be listed once its file has been read." : !src ? "It needs a picture first." : canResize ? "Change the size, or turn it down." : "It cannot be listed like this."}</span>)}
          {canResize && <Act action={resizeDesign} send={{ id: d.id }} label="Change its size" busy="Copying" look={wrong.length ? "plain" : "quiet"} fields={[{ kind: "number", name: "longest", label: "Longest side", unit: "mm", value: longest < 20 ? 80 : longest > 200 ? 200 : Math.round(longest), hint: "Every side changes by the same amount. 200 mm fits every printer on the site. The listing will say we changed the size." }]} yes="Change size" />}
          {d.status !== "hidden" && <Act action={decideDesign} send={{ id: d.id, decision: "return" }} label={d.status === "published" ? "Take it down" : "Turn it down"} busy="Saving" look="quiet" fields={[{ kind: "note", name: "note", label: "Why?", hint: `${d.creatorId ? "The person who listed it sees this." : "Only staff see this."}${stillGoing(d.unposted)}` }]} />}
          {d.status === "published" && <Act action={feature} send={{ id: d.id }} label={d.rank === null ? "Put it on the homepage" : "Move it"} busy="Saving" look="quiet" fields={[{ kind: "number", name: "rank", label: "Position", value: d.rank, hint: "1 is the large one." }]} yes="Save position" />}
          {d.status === "published" && d.rank !== null && <Act action={feature} send={{ id: d.id, rank: "" }} label="Take it off the homepage" busy="Saving" look="quiet" />}
        </Actions>
      </div>
    </li>
  );
}
const Fact = ({ k, children }: { k: string; children: React.ReactNode }) => <div><dt className="inline text-ash">{k} </dt><dd className="inline">{children}</dd></div>;
