import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { count, date, dayLong, money, when } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { requireUser } from "@/server/auth/viewer";
import { Refused } from "@/server/errors";
import { designerProject, type DesignerProjectView } from "@/server/requests/designer-view";
import { Docket, Notice, Prose, Specs, Working } from "@/ui/bits";
import { BriefFiles } from "@/ui/brief-files";
import { PayLine } from "@/ui/earnings";
import { KeepFresh } from "@/ui/keep-fresh";
import { Steps, type Step } from "@/ui/steps";
import { Thread } from "@/ui/thread";
import { Viewer } from "@/ui/viewer";
import { KIND, URGENCY } from "@/ui/words";
import { Seen } from "@/ui/seen";
import { Deliver, HandBack } from "./actions";

export const metadata: Metadata = { title: "Project" };

export default function Page(p: PageProps<"/designer/projects/[code]">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Project {...p} /></Suspense>;
}

/** The same milestones the customer sees, from the other side of the desk. */
function milestones(v: DesignerProjectView): Step[] {
  const p = v.project, sent = v.deliveries.at(-1)?.at ?? null, who = v.brief.customer;
  const all: [string, string, Date | null, boolean][] = [
    ["Brief sent", "Brief sent", v.brief.at, true], ["You were hired", "Get hired", v.order.placedAt, true], ["Designed", "Designing", null, !!sent],
    ["Files sent", p.stage === "changes_requested" ? "Making changes" : "Send the files", sent, !!sent && p.stage !== "changes_requested"], [`${who} approved`, `${who} checks them`, p.approvedAt, !!p.approvedAt], ["You were paid", "You are paid", v.transfer?.paidAt ?? null, v.transfer?.status === "paid"],
  ];
  const at = all.findIndex(([, , , done]) => !done);
  return all.map(([was, is, on, done], i) => { const past = done && (at === -1 || i < at); return { label: past ? was : is, at: past ? on : null, state: past ? "done" : i === at ? "now" : "next" }; });
}

async function Project({ params, searchParams }: PageProps<"/designer/projects/[code]">) {
  const { code } = await params, { userId } = await requireUser(`/designer/projects/${code}`);
  const v = await designerProject(userId, decodeURIComponent(code)).catch((e) => { if (e instanceof Refused) return null; throw e; });
  if (!v) notFound();
  const { order: o, project: p, brief: b, deliveries } = v, reading = deliveries.some((d) => d.files.some((f) => f.reading)), [latest, ...older] = deliveries;
  const ended = ["cancelled", "refunded"].includes(o.status);
  return (
    <>
      <KeepFresh seconds={reading ? 4 : 30} />
      <Seen path={`/designer/projects/${o.code}`} />
      <header className="pt-8 pb-7"><p className="figures text-sm text-ash">Project {o.code}{o.placedAt && `, paid ${when(o.placedAt)}`}</p><h1 className="mt-1 max-w-4xl text-3xl break-words">{o.title}</h1></header>
      {!ended && <Steps className="mb-11" steps={milestones(v)} />}
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0">
          <section className="sheet sheet-flush p-6 sm:p-8" style={matStyle(v.mat)} aria-labelledby="now"><Now v={v} /></section>

          {latest && (
            <section className="mt-12" aria-labelledby="files">
              <h2 id="files" className="border-t-2 border-ink pt-5 text-xl">Version {latest.version} <span className="text-base font-normal tracking-normal text-ash">sent {when(latest.at)}</span></h2>
              {latest.note && <Prose className="mt-3 text-base" text={latest.note} />}
              <div className="mt-5 grid gap-6">
                {latest.files.map((f) => (
                  <div key={f.id}>
                    {f.reading ? <div className="grid aspect-[16/9] content-center rounded-picture bg-desk px-10"><Working>Reading {f.filename}</Working></div> : f.meshId && f.size ? <Viewer className="aspect-[4/3] rounded-picture sm:aspect-[16/9]" meshId={f.meshId} size={f.size} label={`3D view of ${f.filename}. Drag or use the arrow keys to turn it.`} /> : null}
                    <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 text-sm"><a className="link break-all" href={`/api/files/${f.id}`} download>{f.filename}</a>{f.size && <span className="figures text-ash">{f.size.map((n) => n.toFixed(1)).join(" × ")} mm</span>}</p>
                    {f.problem && <Notice tone="problem" className="mt-2">{f.problem} {b.customer} sees this too, so send a fixed version if you can.</Notice>}
                  </div>
                ))}
              </div>
              {older.length > 0 && <details className="mt-7"><summary className="link w-fit cursor-pointer text-sm">Earlier versions</summary><ul className="mt-3 grid gap-2 text-sm">{older.map((d) => <li key={d.version}><b>Version {d.version}</b>, {when(d.at)}: {d.files.map((f, i) => <span key={f.id}>{i > 0 && ", "}<a className="link" href={`/api/files/${f.id}`} download>{f.filename}</a></span>)}</li>)}</ul></details>}
            </section>
          )}

          <section className="mt-12" aria-labelledby="brief">
            <h2 id="brief" className="mb-5 border-t-2 border-ink pt-5 text-xl">The brief</h2>
            <BriefFiles files={v.files.map(({ x, y, z, ...f }) => ({ ...f, size: x ? ([x, y!, z!] as [number, number, number]) : null }))} closed={v.filesOpen ? null : "The customer’s photos and files closed when this project ended. If you kept copies, please delete them."} />
            <Prose className="mt-6 text-base" text={b.description} />
            <Specs className="mt-5 max-w-2xl" rows={[["Kind of job", KIND[b.kind]], ...(b.whatBroke && b.whatBroke !== b.description ? [["What broke", b.whatBroke] as [string, ReactNode]] : []), ...(b.productModel ? [["Came off", b.productModel] as [string, ReactNode]] : []), ...(b.measurements ? [["Sizes given", b.measurements] as [string, ReactNode]] : []), ["Needed", URGENCY[b.urgency]]]} />
          </section>

          {v.threadId && (v.filesOpen || v.talked) && (
            <section id="messages" className="mt-12 scroll-mt-6">
              <h2 className="mb-5 border-t-2 border-ink pt-5 text-xl">Messages with {b.customer}</h2>
              <Thread here={`/designer/projects/${o.code}`} page={(await searchParams).messages} threadId={v.threadId} empty={`Nothing yet. Ask ${b.customer} here if you need a size or another photo.`} />
            </section>
          )}
        </div>

        <aside>
          <Docket lines={[{ label: `${b.customer} paid`, cents: o.totalCents }, ...(o.backCents ? [{ label: "Refunded to them", cents: -o.backCents }] : []), ...(o.earningsCents ? [{ label: "Our commission", cents: -o.commissionCents }] : [])]} totalCents={o.earningsCents} totalLabel="You earn" />
          {v.transfer && <PayLine t={v.transfer} page="designer" />}
          <div className="mt-9 border-t-2 border-ink pt-5"><h2 className="text-lg">What you agreed</h2><Prose className="mt-3 text-base" text={p.scope} /><Specs className="mt-3" rows={[["Rounds of changes", p.revisions ? `${p.revisionsUsed} of ${p.revisions} used` : "None included"], ...(p.dueOn && o.status === "in_progress" ? [["Files due", dayLong(p.dueOn)] as [string, string]] : [])]} /></div>
          {o.status === "in_progress" && !v.problem && <div className="mt-6"><HandBack code={o.code} customer={b.customer} paid={money(o.totalCents)} /></div>}
          {v.review && <div className="mt-9 border-t-2 border-ink pt-5"><h2 className="text-lg">Their review</h2><p className="mt-2"><b className="figures">{v.review.rating} out of 5.</b> {v.review.body}</p></div>}
          <div className="mt-9 border-t-2 border-ink pt-5"><h2 className="text-lg">What has happened</h2><ol className="mt-3 grid gap-3 text-sm">{v.history.map((e) => <li key={e.id}><time className="figures block text-ash" dateTime={e.at.toISOString()}>{when(e.at)}</time>{e.message}</li>)}</ol></div>
        </aside>
      </div>
    </>
  );
}

function Now({ v }: { v: DesignerProjectView }) {
  const { order: o, project: p } = v, who = v.brief.customer;
  const say = (title: string, body: ReactNode, action?: ReactNode) => <><h2 id="now" className="text-2xl">{title}</h2><div className="mt-3 max-w-prose">{body}</div>{action && <div className="mt-6">{action}</div>}</>;
  if (o.status === "refunded" || o.status === "cancelled") return say(o.status === "refunded" ? "Refunded" : "This project has ended", <>{who} {o.status === "refunded" && !v.problem ? "got their money back" : "is getting their money back"}. Nothing else for you to do.</>);
  if (v.problem === "agreed") return say(`${who} is getting money back`, "We agreed to that, and it is on its way. You are paid your share of whatever is left.");
  if (v.problem) return say(`${who} has reported a problem`, <>Our team is looking at it and may message you. You will not be paid for this project until it is settled. Reply to {who} below if you can help sort it out.</>);
  if (p.stage === "changes_requested") return say(`${who} asked for changes`, <>{v.wanted && <blockquote className="border-l-[3px] border-ink pl-4 font-text text-lg leading-relaxed whitespace-pre-line">{v.wanted}</blockquote>}<p className="mt-3 text-sm text-ash">Round {p.revisionsUsed} of {p.revisions}.</p></>, <Deliver code={o.code} customer={who} again />);
  if (o.status === "in_progress") return say(p.dueOn ? `Send your files by ${dayLong(p.dueOn)}` : "Send your files here", <>{who} has {count(POLICY.designReviewDays, "day")} to check them. You are paid when they approve, or when that time is up.</>, <Deliver code={o.code} customer={who} again={false} />);
  if (o.status === "delivered") return say(`${who} is checking your files`, <>{p.checkBy && <>They have until <b>{date(p.checkBy)}</b>. If they say nothing by then, it counts as approved and you are paid.</>}</>);
  return say("Approved", <>{v.transfer?.status === "paid" ? `${money(v.transfer.amountCents)} is in your payout balance.` : `${money(o.earningsCents)} is waiting to be sent to you.`} {who} can now have it printed.</>);
}
