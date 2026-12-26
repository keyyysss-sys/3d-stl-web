import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { count, date, dayLong, money, moneyShort, when } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { getViewer } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { Refused } from "@/server/errors";
import { STATUS_LABEL } from "@/server/orders/state";
import { designers } from "@/server/public";
import { whatBecame, type Standing } from "@/server/requests/asked";
import { designSteps, requestView, type RequestView } from "@/server/requests/view";
import { DemoTag, Notice, Prose, Rating, Specs, Status, Working } from "@/ui/bits";
import { FileList } from "@/ui/file-list";
import { KeepFresh } from "@/ui/keep-fresh";
import { LinkNeeded } from "@/ui/link-needed";
import { Into, NameStrip, NameTag } from "@/ui/name-tag";
import { RefundLines } from "@/ui/refund-lines";
import { one } from "@/ui/searched";
import { Steps } from "@/ui/steps";
import { Thread } from "@/ui/thread";
import { Viewer } from "@/ui/viewer";
import { AVAILABLE, KIND, URGENCY } from "@/ui/words";
import { Seen } from "@/ui/seen";
import { ProblemForm, ReviewForm } from "../../orders/[code]/actions";
import { tellMe } from "@/app/actions/briefs";
import { WayBack } from "@/ui/way-back";
import { AskSomeoneElse, ChooseDesigners, CloseBrief, Decide, HireButton, PrintProject, type Option } from "./actions";

export const metadata: Metadata = { title: "Your brief", robots: { index: false }, referrer: "no-referrer" };

export default function Page(p: PageProps<"/requests/[code]">) {
  return <Suspense fallback={<div className="wrap py-12"><div className="hold h-[70vh]" /></div>}><Brief {...p} /></Suspense>;
}

async function Brief({ params, searchParams }: PageProps<"/requests/[code]">) {
  const { code } = await params, q = await searchParams, viewer = await getViewer();
  let v: RequestView;
  try {
    v = await requestView(viewer, decodeURIComponent(code));
  } catch (e) {
    if (e instanceof Refused && e.status === 404) return <LinkNeeded what="brief" back={`/requests/${code}`} signedIn={!!viewer.user} />;
    throw e;
  }
  // With an account they hear from us anyway, and their account lists the brief.
  const back = !viewer.user && <WayBack className="mt-5" what="brief" action={tellMe} send={{ code: v.request.code }} link={v.request.link} email={v.request.email} live={emailLive()} />, mails = emailLive() && !!viewer.user && v.request.email;
  const r = v.request, p = v.project, hired = p && v.asked.find((a) => a.id === p.designerId);
  const talk = v.asked.find((a) => a.slug === one(q.chat)) ?? hired ?? v.asked.filter((a) => a.thread?.last).toSorted((a, b) => +b.thread!.last! - +a.thread!.last!)[0] ?? null;
  const are = (...s: Standing[]) => v.asked.filter((a) => s.includes(a.standing)), quotes = are("quoted"), waiting = are("looking", "quiet"), out = are("passed", "away");
  const closed = !p && r.status === "closed", over = closed || (!!p && (p.stage === "cancelled" || ["cancelled", "refunded"].includes(p.order.status)));
  const nobody = !p && !closed && v.asked.length > 0 && !are("quoted", "looking").length;
  const choosing = !p && !closed && v.room > 0 && (!v.asked.length || nobody || !!one(q.choose));
  const options: Option[] = choosing ? (await designers({ limit: 200 })).filter((d) => !v.asked.some((a) => a.id === d.id) && d.userId !== viewer.userId).map((d) => ({
    id: d.id, slug: d.slug, name: d.displayName, headline: d.headline, place: `${d.suburb}, ${d.state}`, free: AVAILABLE[d.availability], from: d.minimumProjectCents, isDemo: d.isDemo, ratingSum: d.ratingSum, ratingCount: d.ratingCount, student: d.student, into: d.into, mat: d.mat,
    fits: d.specs.some((s) => s.id === r.specialisationId), pictures: d.portfolio.filter((w) => w.imagePath || w.imageFileId).slice(0, 3).map((w) => w.imagePath ?? `/api/files/${w.imageFileId}`),
  })) : [];
  return (
    <div className="wrap pb-24">
      {((waiting.length > 0 && !closed) || (p && !["approved", "settled", "cancelled"].includes(p.stage)) || v.deliveries.some((d) => d.files.some((f) => f.reading))) && <KeepFresh seconds={v.deliveries.some((d) => d.files.some((f) => f.reading)) ? 4 : 25} />}
      <Seen path={`/requests/${r.code}`} />
      <header className="pt-8 pb-7 md:pt-12">
        <p className="figures text-sm text-ash">{r.kind === "repair" || r.kind === "reverse_engineer" ? "Repair" : "Design"} brief {r.code}, written {when(r.at)}</p>
        <h1 className="mt-1 text-3xl break-words">{r.title}</h1>
      </header>
      {p?.simulated && <Notice className="mb-7">This project was paid with a simulated payment. No money was taken.</Notice>}
      {!over && <Steps className="mb-10 sm:mb-12" steps={designSteps(v)} />}
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0">
          {closed ? (
            <section className="sheet sheet-flush p-6 sm:p-8"><h2 className="text-2xl">You closed this brief</h2><p className="mt-3 max-w-prose">Nobody is working on it and you owe nothing. If you need it after all, your words and photos are still here.</p><div className="mt-6"><AskSomeoneElse code={r.code} label="Ask again" /></div></section>
          ) : p && hired ? <Project v={v} name={hired.name} mat={hired.mat} /> : (
            <>
              {quotes.length > 0 && <Compare code={r.code} quotes={quotes} email={r.email} />}
              {nobody ? (
                <section className="sheet sheet-flush p-6 sm:p-8"><h2 className="text-2xl">{waiting.length ? "No answer yet" : v.asked.length === 1 ? "They cannot take this one" : "Nobody can take this yet"}</h2><p className="mt-3 max-w-prose">{whatBecame(v.asked)} Choose somebody else below. Your words and photos go with it, so there is nothing to write again.{waiting.length > 0 && ` If ${waiting.length === 1 ? `${waiting[0].name} still answers` : "one of them still answers"}, you will see it here.`}</p></section>
              ) : v.asked.length > 0 && !quotes.length && (
                <section className="sheet sheet-flush p-6 sm:p-8"><h2 className="text-2xl">Waiting for quotes</h2><p className="mt-3 max-w-prose">{count(are("looking").length, "designer has", "designers have")} your brief. Their prices appear on this page{mails && `, and we will email ${mails}`}. Most people answer faster if you reply to their questions below.</p>{back}</section>
              )}
              {(waiting.length > 0 || out.length > 0) && (
                <section className="mt-9" aria-labelledby="asked">
                  <h2 id="asked" className="text-lg">{quotes.length ? "Others you asked" : "Who you asked"}</h2>
                  <ul className="mt-2 border-t border-line">
                    {[...waiting, ...out].map((a) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-3"><span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><NameStrip name={a.name} mat={a.mat} href={a.standing === "away" ? undefined : `/designers/${a.slug}`} className="text-lg" />{" "}{a.isDemo && <DemoTag />}</span><span className="flex items-center gap-5 text-sm">{a.standing === "passed" ? <span className="text-ash">Cannot take this one</span> : a.standing === "away" ? <span className="text-ash">No longer takes work here</span> : <><Status>{a.standing === "quiet" ? "No answer yet" : "Has your brief"}</Status><Link className="link" href={`/requests/${r.code}?chat=${a.slug}#messages`}>Message{a.thread?.unread && " (new)"}</Link></>}</span></li>)}
                  </ul>
                </section>
              )}
              {choosing && (
                <section aria-labelledby="choose" className={v.asked.length ? "mt-14 scroll-mt-6 border-t-2 border-ink pt-7" : undefined} id="more">
                  <h2 id="choose" className="text-2xl">{nobody ? "Ask somebody else" : v.asked.length ? "Ask more designers" : "Who should see it?"}</h2>
                  <p className="mt-2 mb-6 max-w-prose">Only the people you tick can read your brief. They reply here with a price{mails ? ", and we email you each time." : "."}</p>
                  {options.length ? <ChooseDesigners code={r.code} options={options} room={v.room} nobody={!v.asked.length && !options.some((o) => o.fits) ? r.specialisation : null} /> : <p className="border-y-2 border-ink py-8">Nobody {v.asked.length > 0 && "else "}is taking work right now. Your brief is saved, so come back and choose when someone joins.</p>}
                </section>
              )}
              {!choosing && v.room > 0 && v.asked.length > 0 && <p className="mt-5"><Link className="link font-bold" href={`/requests/${r.code}?choose=1#more`}>Ask more designers</Link></p>}
            </>
          )}
          {talk?.thread && !(over && !talk.thread.last) && (
            <section id="messages" className="mt-14 scroll-mt-6 border-t-2 border-ink pt-5">
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h2 className="text-xl">Messages with {talk.name}</h2>
                {v.asked.filter((a) => a !== talk && a.thread && (hired ? a === hired || a.thread.last : a.thread.last || waiting.includes(a) || quotes.includes(a))).map((a) => <Link key={a.id} scroll={false} className="link text-sm" href={`/requests/${r.code}?chat=${a.slug}#messages`}>{a.name}{a.thread!.unread && " (new)"}</Link>)}
              </div>
              <Thread here={`/requests/${r.code}?chat=${talk.slug}`} page={q.messages} threadId={talk.thread.id} empty={`Nothing yet. ${talk.name} may ask about sizes or fit here, and you can too.`} />
            </section>
          )}
        </div>
        <aside className="lg:border-l lg:border-line lg:pl-10">
          {p && hired && <div className="mat mb-9 p-4 pt-7 pl-7" style={matStyle(hired.mat)}><NameTag tag={{ does: `Designs in ${hired.suburb}`, ...hired }} href={hired.standing === "away" ? undefined : `/designers/${hired.slug}`} /></div>}
          <h2 className="text-lg">Your brief</h2>
          <Prose className="mt-3 text-base" text={r.description} />
          <FileList className="mt-5" files={v.files} />
          <Specs className="mt-5" rows={[
            ["Kind of job", KIND[r.kind]], ["Kind of work", r.specialisation], ...(r.productModel ? [["Came off", r.productModel] as [string, ReactNode]] : []), ...(r.measurements ? [["Sizes given", r.measurements] as [string, ReactNode]] : []),
            ["Needed", URGENCY[r.urgency]], ["Budget", r.budgetCents ? moneyShort(r.budgetCents) : "Not given"],
          ]} />
          {p && <ProjectSide v={v} />}
          {!p && !closed && <div className="mt-6"><CloseBrief code={r.code} told={quotes.length + waiting.length} /></div>}
        </aside>
      </div>
    </div>
  );
}

/** Quotes side by side, with every row lined up so they can really be compared. */
function Compare({ code, quotes, email }: { code: string; quotes: RequestView["asked"]; email: string | null }) {
  const low = Math.min(...quotes.map((a) => a.quote!.priceCents)), fast = Math.min(...quotes.map((a) => a.quote!.deliveryDays));
  return (
    <section aria-labelledby="quotes" className="mt-2">
      <h2 id="quotes" className="text-2xl">{quotes.length === 1 ? "Your first quote" : "Compare your quotes"}</h2>
      <p className="mt-2 max-w-prose text-ash">You pay when you hire someone. They are paid after you approve the files.</p>
      <ul className={cx("mt-6 grid gap-x-8 gap-y-10", quotes.length > 1 && "sm:grid-cols-2", quotes.length > 2 && "xl:grid-cols-3")}>
        {quotes.map((a) => {
          const o = a.quote!;
          return (
            <li key={a.id} className={cx("row-span-6 grid grid-rows-subgrid content-start gap-y-3 border-t-[3px] border-ink pt-4", quotes.length === 1 && "max-w-xl")}>
              <div aria-hidden className="grid grid-cols-3 gap-1.5">{a.pictures.map((s) => <span key={s} className="relative aspect-square overflow-hidden rounded-picture bg-bed"><Image src={s} alt="" fill sizes="8rem" className="object-cover" /></span>)}</div>
              <div><h3><NameStrip name={a.name} mat={a.mat} href={`/designers/${a.slug}`} /></h3><p className="mt-1.5 text-sm"><Into ids={a.into} /> {a.isDemo && <DemoTag />}</p><p className="text-sm text-ash"><Rating sum={a.ratingSum} count={a.ratingCount} /></p></div>
              <p className="figures text-3xl font-extrabold">{moneyShort(o.priceCents)}{quotes.length > 1 && o.priceCents === low && <span className="ml-2 align-middle text-sm font-bold tracking-normal">Lowest</span>}</p>
              <Specs rows={[["Ready in", <span key="d">{count(o.deliveryDays, "day")}{quotes.length > 1 && o.deliveryDays === fast && <b> Soonest</b>}</span>], ["Rounds of changes", o.revisions ? String(o.revisions) : "None included"]]} />
              <Prose className="text-base" text={o.scope} />
              <div className="self-end"><HireButton code={code} proposalId={o.id} first={quotes.length === 1} price={moneyShort(o.priceCents)} name={a.name.split(" ")[0]} email={email} />{a.thread && <Link className="btn-quiet mt-1 inline-flex items-center text-sm" href={`/requests/${code}?chat=${a.slug}#messages`}>Ask {a.name.split(" ")[0]} a question</Link>}</div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Project({ v, name, mat }: { v: RequestView; name: string; mat: string }) {
  const p = v.project!, [latest, ...older] = v.deliveries, files = latest?.files.filter((f) => f.printable) ?? [];
  const approved = v.deliveries.flatMap((d) => d.files).find((f) => f.id === p.approvedFileId);
  const done = !!p.approvedAt, owed = p.refunds.find((x) => x.status === "failed");
  return (
    <>
      <section className="sheet sheet-flush p-6 sm:p-8" style={matStyle(mat)} aria-labelledby="now">
        {p.stage === "cancelled" || ["cancelled", "refunded"].includes(p.order.status) ? (
          <>
            <h2 id="now" className="text-2xl">{p.order.status === "refunded" && !owed ? "Refunded" : "This project has ended"}</h2>
            <p className="mt-3 max-w-prose">{owed ? `We still owe you ${money(owed.amountCents)}, because the refund did not go through. Our team has been told and will sort it out with you.` : (p.order.status === "refunded" ? p.ended?.replace("is being refunded", "has been refunded") : p.ended) ?? (p.refunds.some((x) => x.status === "succeeded") ? "Your money has been sent back." : "Nothing more will happen on it.")}</p>
            {p.stage === "cancelled" && <><p className="mt-3 max-w-prose">Your brief, photos and files are saved, so you can send the same brief to another designer.</p><div className="mt-6"><AskSomeoneElse code={v.request.code} /></div></>}
          </>
        )
          : done ? (
            <>
              <h2 id="now" className="text-2xl">{v.prints.length ? "Approved and sent to print" : "Approved. Ready to print."}</h2>
              <p className="mt-3 max-w-prose">{approved ? <>The file is yours to keep: <a className="link break-all" href={`/api/files/${approved.id}`} download>{approved.filename}</a>. </> : null}See the full price on the next page before you decide.</p>
              {v.prints.length > 0 && <ul className="mt-4 grid gap-1">{v.prints.map((x) => <li key={x.code}><Link className="link font-bold" href={`/orders/${x.code}`}>Print order {x.code}</Link> <span className="text-sm text-ash">{STATUS_LABEL[x.status]}</span></li>)}</ul>}
              <div className="mt-6"><PrintProject projectId={p.id} again={v.prints.length > 0} /></div>
            </>
          ) : p.stage === "delivered" ? <><h2 id="now" className="text-2xl">Check your design</h2><p className="mt-3 max-w-prose">{name} sent version {latest.version}. Turn it around, check the sizes, then approve it or ask for changes{p.autoApproveAt && <> by <b>{date(p.autoApproveAt)}</b>. After that it counts as approved</>}.</p></>
          : p.stage === "changes_requested" ? <><h2 id="now" className="text-2xl">{name} is making your changes</h2><p className="mt-3">The next version will appear here.</p></>
          : <><h2 id="now" className="text-2xl">{name} is designing it</h2><p className="mt-3">{p.dueOn ? <>Due by <b>{dayLong(p.dueOn)}</b>. </> : ""}The files will appear here. You have {POLICY.designReviewDays} days to check them once they do.</p></>}
      </section>
      {latest && (
        <section className="mt-10" aria-labelledby="files">
          <h2 id="files" className="text-xl">Version {latest.version} <span className="text-base font-normal tracking-normal text-ash">sent {when(latest.at)}</span></h2>
          {latest.note && <Prose className="mt-3 text-base" text={latest.note} />}
          <div className="mt-5 grid gap-6">
            {latest.files.map((f) => (
              <div key={f.id}>
                {f.reading ? <div className="grid aspect-[16/9] content-center rounded-picture bg-desk px-10"><Working>Reading {f.filename}</Working></div> : f.meshId && f.size ? <Viewer className="aspect-[4/3] rounded-picture sm:aspect-[16/9]" meshId={f.meshId} size={f.size} label={`3D view of ${f.filename}. Drag or use the arrow keys to turn it.`} /> : null}
                <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 text-sm"><a className="link break-all" href={`/api/files/${f.id}`} download>{f.filename}</a>{f.size && <span className="figures text-ash">{f.size.map((n) => n.toFixed(1)).join(" × ")} mm</span>}</p>
                {f.problem && <Notice tone="problem" className="mt-2">{f.problem}</Notice>}
              </div>
            ))}
          </div>
          {p.stage === "delivered" && !p.openProblem && <div className="mt-7"><Decide orderCode={p.order.code} left={p.revisions - p.revisionsUsed} files={files.map((f) => ({ id: f.id, filename: f.filename }))} /></div>}
          {older.length > 0 && <details className="mt-8"><summary className="link w-fit cursor-pointer text-sm">Earlier versions</summary><ul className="mt-3 grid gap-2 text-sm">{older.map((d) => <li key={d.version}><b>Version {d.version}</b>, {when(d.at)}: {d.files.map((f, i) => <span key={f.id}>{i > 0 && ", "}<a className="link" href={`/api/files/${f.id}`} download>{f.filename}</a></span>)}</li>)}</ul></details>}
        </section>
      )}
      {["completed"].includes(p.order.status) && !p.review && <section className="mt-12 border-t-2 border-ink pt-5"><h2 className="mb-5 text-xl">How did {name} do?</h2><ReviewForm code={p.order.code} /></section>}
      {p.review && <section className="mt-12 border-t-2 border-ink pt-5"><h2 className="mb-3 text-xl">Your review</h2><p><b className="figures">{p.review.rating} out of 5.</b> {p.review.body}</p></section>}
    </>
  );
}

function ProjectSide({ v }: { v: RequestView }) {
  const p = v.project!;
  return (
    <div className="mt-9 border-t-2 border-ink pt-5">
      <h2 className="text-lg">What you agreed</h2>
      <Prose className="mt-3 text-base" text={p.scope} />
      <Specs className="mt-4" rows={[["Paid", money(p.priceCents)], ["Rounds of changes", `${p.revisionsUsed} of ${p.revisions} used`], ...(p.dueOn && p.order.status === "in_progress" ? [["Due", dayLong(p.dueOn)] as [string, string]] : []), ["Order", p.order.code]]} />
      <RefundLines refunds={p.refunds} />
      {!p.openProblem && ["in_progress", "delivered", "completed"].includes(p.order.status) && <div className="mt-4"><ProblemForm design code={p.order.code} /></div>}
    </div>
  );
}
