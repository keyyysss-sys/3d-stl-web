import type { Metadata } from "next";
import Link from "@/ui/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { dayLong, duration, fileSize, grams, km, money, size, when } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { requireUser } from "@/server/auth/viewer";
import { Refused } from "@/server/errors";
import { makerJob, type MakerJobView } from "@/server/orders/maker-view";
import { titles } from "@/server/orders/parcel";
import { STATUS_LABEL } from "@/server/orders/state";
import { Docket, Said, Specs, Swatch } from "@/ui/bits";
import { PayLine } from "@/ui/earnings";
import { KeepFresh } from "@/ui/keep-fresh";
import { Thread } from "@/ui/thread";
import { Viewer } from "@/ui/viewer";
import { DETAIL, STRENGTH } from "@/ui/words";
import { Seen } from "@/ui/seen";
import { Answer, Copy, GiveUp, HandOver, Post, Ready, Start } from "./actions";

export const metadata: Metadata = { title: "Job" };

export default function Page(p: PageProps<"/maker/jobs/[code]">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Job {...p} /></Suspense>;
}

const GONE: Record<string, string> = {
  declined: "You passed on this one", expired: "The time to answer ran out", cancelled_by_maker: "You handed this one back", withdrawn: "This job was taken back, because you paused or the customer cancelled",
  offered: "The customer cancelled this order before you answered", accepted: "This job is no longer with you", fulfilled: "This job is no longer with you",
};
/** A price they worked out themselves is never passed on. */
const wentOn = (how: string, handPriced: boolean) => `${GONE[how]}${!handPriced && ["declined", "expired", "cancelled_by_maker"].includes(how) ? ", so it went to another maker" : ""}.`;

async function Job({ params, searchParams }: PageProps<"/maker/jobs/[code]">) {
  const { code } = await params, { userId } = await requireUser(`/maker/jobs/${code}`);
  const v = await makerJob(userId, decodeURIComponent(code)).catch((e) => { if (e instanceof Refused) return null; throw e; });
  if (!v) notFound();
  if (v.gone) return <div className="max-w-2xl py-12"><h1 className="text-2xl">{v.title}</h1><p className="mt-3 text-lg">{wentOn(v.how, v.handPriced)}</p><Link href="/maker" className="btn btn-plain mt-7">Back to your jobs</Link></div>;
  const { order: o, part: p, slice: s } = v, make = `${p.quantity} × ${p.material}`, toMake = ["finding_maker", "accepted", "printing"].includes(o.status);
  return (
    <>
      <KeepFresh seconds={30} />
      <Seen path={`/maker/jobs/${o.code}`} />
      <header className="pt-8 pb-6"><p className="figures text-sm text-ash">Job {o.code}{o.placedAt && `, paid ${when(o.placedAt)}`}</p><h1 className="mt-1 text-3xl break-words">{o.title}</h1></header>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0">
          <section className="sheet sheet-flush p-6 sm:p-8" style={matStyle(v.maker.mat)} aria-labelledby="now"><Now v={v} /></section>

          <section className="mt-12" aria-labelledby="print">
            <h2 id="print" className="border-t-2 border-ink pt-5 text-xl">{toMake ? "Print it like this" : ["cancelled", "refunded"].includes(o.status) ? "What it was" : "What you made"}</h2>
            <div className={cx("mt-5 grid gap-x-10 gap-y-6", v.file ? "md:grid-cols-2" : "max-w-xl")}>
              {!v.file ? null : p.meshId && p.size ? <Viewer className="aspect-square self-start rounded-picture" meshId={p.meshId} size={p.size} colour={p.hex ?? undefined} label={`3D view of ${o.title}. Drag or use the arrow keys to turn it.`} /> : <div className="grid aspect-square place-items-center rounded-picture bg-desk px-8 text-center text-sm text-ash">We could not draw this file. Open it in your slicer.</div>}
              <div>
                <Specs className="-mt-2.5" rows={[
                  [toMake ? "Make" : "Asked for", <b key="q">{make}</b>], ...(p.colour ? [["Colour", <span key="c" className="inline-flex items-center gap-2">{p.hex && <Swatch hex={p.hex} />}{p.colour}</span>] as [string, ReactNode]] : []),
                  ["On", `${v.printer.name}, ${v.printer.model}`], ...(p.size ? [["Size", size(...p.size)] as [string, ReactNode]] : []), ["Detail", DETAIL[p.quality]], ["Strength", STRENGTH[p.strength]], ["Supports", p.supports ? "On where the slicer needs them" : "Off"], ["Which way up", p.autoOrient ? "Turned flat by the slicer" : "As the file has it"],
                  ...(s ? [["Time for one", duration(s.printSeconds)], ...(p.quantity > 1 ? [["Time for all", duration(s.printSeconds * p.quantity)] as [string, ReactNode]] : []), ["Plastic for one", grams(s.grams)]] as [string, ReactNode][] : []),
                ]} />
              </div>
            </div>
            {v.file && <div className="mt-6 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
              {s?.projectFileId && <div><a className="link font-bold" href={`/api/files/${s.projectFileId}`} download>Download the ready-to-print project</a><p className="mt-1 text-sm text-ash">3MF for OrcaSlicer {s.version}, with the exact settings the price came from.</p></div>}
              <div><a className="link font-bold break-all" href={`/api/files/${v.file.id}`} download>Download {v.file.filename}</a><p className="mt-1 text-sm text-ash">The original model, {fileSize(v.file.bytes)}.</p></div>
            </div>}
            {s && (
              <details className="mt-5"><summary className="link w-fit cursor-pointer text-sm">Slicer profiles and settings</summary>
                <Specs className="mt-2 max-w-xl" rows={[["Machine", s.machine], ["Process", s.process], ["Filament", s.filament], ["Layers", String(s.layers ?? "")], ...Object.entries(s.settings).map(([k, x]) => [k.replaceAll("_", " "), x] as [string, string])]} />
                {s.warnings.length > 0 && <p className="mt-3 text-sm"><b>The slicer warned:</b> {s.warnings.join(" ")}</p>}
              </details>
            )}
            {p.handPriced && <p className="mt-5 text-sm">You set the price for this one yourself, so there is no slicer project.</p>}
            {p.said && <Said className="mt-4 max-w-xl" said={p.said} you="maker" />}
            {v.design && <p className="mt-5 text-sm text-ash">From {v.design.slug ? <Link className="link" href={`/designs/${v.design.slug}`}>our design library</Link> : "our design library"}, by {v.design.creator}. Licence: {v.design.licence}. Please do not reuse the file for anything else.</p>}
            {!v.design && <p className="mt-5 text-sm text-ash">{v.file ? "This is the customer’s own file. Use it for this job only, then delete it." : "The customer’s file closed when this job ended. If you kept a copy, please delete it."}</p>}
          </section>

          {(v.file || v.talked) && (
            <section id="messages" className="mt-12 scroll-mt-6">
              <h2 className="mb-5 border-t-2 border-ink pt-5 text-xl">Messages with {v.customer}</h2>
              {v.threadId ? <Thread here={`/maker/jobs/${o.code}`} page={(await searchParams).messages} threadId={v.threadId} empty={v.problem ? "Nothing yet." : `Nothing yet. Tell ${v.customer} if something about the file worries you before you print it.`} /> : <p className="text-ash">You can message {v.customer} once you accept.</p>}
            </section>
          )}
        </div>

        <aside>
          <Delivery v={v} />
          {v.parcel.length > 0 && (
            <section className="mt-6" aria-labelledby="with">
              <h2 id="with" className="text-lg">In the same parcel</h2>
              <ul className="mt-2 border-t border-line text-sm">{v.parcel.map((x) => <li key={x.code} className="flex items-baseline justify-between gap-5 border-b border-line py-2.5"><Link href={`/maker/jobs/${x.code}`} className="link font-bold">{x.title}</Link><span className="text-ash">{x.status === "finding_maker" ? "Waiting for your answer" : STATUS_LABEL[x.status]}</span></li>)}</ul>
            </section>
          )}
          <div className="mt-9"><Docket lines={[{ label: "The customer paid", cents: o.totalCents, note: o.postageCents ? `Includes ${money(o.postageCents)} for ${o.postageLabel.toLowerCase()}` : o.delivery === "collect" ? "Collection, so no postage" : o.postageLabel }, ...(v.backCents ? [{ label: "Refunded to them", cents: -v.backCents }] : []), ...(v.earningsCents ? [{ label: "Our commission", cents: -v.commissionCents }] : [])]} totalCents={v.earningsCents} totalLabel="You earn" /></div>
          {v.transfer && <PayLine t={v.transfer} page="maker" />}
          {!v.offered && ["accepted", "printing"].includes(o.status) && <div className="mt-7"><GiveUp id={o.id} prints={v.prints} handPriced={p.handPriced} /></div>}
          {v.review && <div className="mt-9 border-t-2 border-ink pt-5"><h2 className="text-lg">Their review</h2><p className="mt-2"><b className="figures">{v.review.rating} out of 5.</b> {v.review.body}</p></div>}
          <div className="mt-9 border-t-2 border-ink pt-5"><h2 className="text-lg">What has happened</h2><ol className="mt-3 grid gap-3 text-sm">{v.events.map((e) => <li key={e.id}><time className="figures block text-ash" dateTime={e.at.toISOString()}>{when(e.at)}</time>{e.message}</li>)}</ol></div>
        </aside>
      </div>
    </>
  );
}

/** The parcel label once there is an address, and only the suburb before that. */
function Delivery({ v }: { v: MakerJobView }) {
  const o = v.order, a = v.shipTo;
  if (o.delivery === "collect") return <div className="border-[3px] border-ink p-5"><h2 className="text-lg">Collection</h2><p className="mt-2">{v.customer} picks it up from you{v.distanceKm !== null && ` and lives ${km(v.distanceKm).toLowerCase()} away`}. {v.offered ? "They only see your address after you accept." : "They can see your address and collection notes now."}</p></div>;
  if (!a) return <div className="border-[3px] border-ink p-5"><h2 className="text-lg">Post to {v.going}</h2><p className="mt-2 text-sm">{v.offered ? "You get the full address when you accept." : "The address has been removed now that the job is finished."}</p></div>;
  const lines = [a.name, a.line1, a.line2, `${a.suburb} ${a.state} ${a.postcode}`].filter((x): x is string => !!x);
  return (
    <div className="border-[3px] border-ink p-5">
      <h2 className="text-sm font-bold">Post to</h2>
      <address className="mt-2 text-xl leading-snug font-bold not-italic">{lines.map((l) => <span key={l} className="block break-words">{l}</span>)}</address>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-5 border-t border-line pt-2 text-sm"><span>{o.postageLabel}{o.postageCents > 0 && `, ${money(o.postageCents)} paid`}</span><Copy text={lines.join("\n")}>Copy address</Copy></div>
    </div>
  );
}

function Now({ v }: { v: MakerJobView }) {
  const o = v.order, collect = o.delivery === "collect";
  const say = (title: string, body: ReactNode, action?: ReactNode) => <><h2 id="now" className="text-2xl">{title}</h2><div className="mt-3 max-w-prose">{body}</div>{action && <div className="mt-6">{action}</div>}</>;
  const by = o.dispatchBy && <>{collect ? "Have it ready" : "Post it"} by <b>{dayLong(o.dispatchBy)}</b>.</>;
  if (o.status === "refunded") return say("Refunded", `The customer ${v.problem ? "is getting" : "got"} their money back for this one.`);
  if (v.problem === "agreed") return say(`${v.customer} is getting money back`, "We agreed to that, and it is on its way. You are paid your share of whatever is left.");
  if (v.problem) return say("The customer has reported a problem", <>Our team is looking at it and may message you. You will not be paid for this job until it is settled. Reply to {v.customer} below if you can help sort it out.</>);
  const several = v.prints > 1, all = [{ title: o.title }, ...v.parcel];
  if (v.offered) return say(several ? `Take ${v.prints === 2 ? "both prints" : `all ${v.prints} prints`} for ${money(v.altogetherCents)}?` : `Take this job for ${money(v.earningsCents)}?`, <>
    {several && <p className="mb-2">{v.customer} wants {titles(all)} posted in one parcel, so you take {v.prints === 2 ? "both or neither" : "all of them or none"}.</p>}
    <p>{several ? "They fit your printers" : `It fits your ${v.printer.name}`} and you list the material as in stock. {by && <>{v.customer} was told {several ? "they" : "it"} would be {collect ? "ready" : "posted"} by <b>{dayLong(o.dispatchBy!)}</b>. If your queue makes that later, we tell them the new date when you accept.</>}</p>
    <p className="mt-2">Answer by <b>{when(v.respondBy)}</b>{v.part.handPriced ? `. You worked this price out yourself, so nobody else can take it. If you cannot, ${v.customer} can have their money back.` : `, or ${several ? "they go" : "it goes"} to another maker.`}</p>
  </>, <Answer id={o.id} prints={v.prints} />);
  const whole = several && <>This covers everything in the parcel: {titles(all)}. </>;
  switch (o.status) {
    case "accepted": return say("Ready when you are", <>{by} Press this when the first layer is down, so {v.customer} knows it is under way. {whole}</>, <Start id={o.id} />);
    case "printing": return collect ? say("Printing", <>{by} We tell {v.customer} it is ready and show them your address.</>, <Ready id={o.id} />) : say("Printing", <>{by} When it is in the post, tell us how it was sent. {whole}</>, <Post id={o.id} />);
    case "ready": return say("Waiting to be collected", <>{v.customer} knows it is ready. They have {POLICY.daysToCheck} days after collecting to tell us about a problem, and then you are paid.</>, <HandOver id={o.id} />);
    case "dispatched": return say("In the post", <><p>Sent with {o.carrier}{o.trackingNumber && <>, tracking {o.trackingUrl ? <a className="link" href={o.trackingUrl} rel="noreferrer">{o.trackingNumber}</a> : <b className="figures">{o.trackingNumber}</b>}</>}. You are paid when {v.customer} confirms it arrived.</p><p className="mt-2 text-sm text-ash">If they forget, the job finishes by itself a few days after the parcel should have arrived.</p></>);
    case "delivered": return say("With the customer", <>{v.customer} has {POLICY.daysToCheck} days to check it. If there is no problem, you are paid automatically.</>);
    case "completed": return say("Finished", <>Nice work. {v.transfer?.status === "paid" ? `${money(v.transfer.amountCents)} is in your payout balance.` : `${money(v.earningsCents)} is waiting to be sent to you.`}</>);
    default: return say("Cancelled", "This job will not go ahead. Nothing else for you to do.");
  }
}
