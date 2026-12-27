import type { Metadata } from "next";
import Link from "@/ui/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { casualWage } from "@/lib/wage";
import { count, moneyShort, when } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { requireUser } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { Refused } from "@/server/errors";
import { designerBrief } from "@/server/requests/designer-view";
import { Prose, Specs } from "@/ui/bits";
import { BriefFiles } from "@/ui/brief-files";
import { KeepFresh } from "@/ui/keep-fresh";
import { Thread } from "@/ui/thread";
import { KIND, URGENCY } from "@/ui/words";
import { Seen } from "@/ui/seen";
import { Pass, QuoteForm, SentQuote } from "./quote-form";

export const metadata: Metadata = { title: "Brief" };

export default function Page(p: PageProps<"/designer/requests/[code]">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Brief {...p} /></Suspense>;
}

async function Brief({ params, searchParams }: PageProps<"/designer/requests/[code]">) {
  const { code } = await params, { userId } = await requireUser(`/designer/requests/${code}`);
  const v = await designerBrief(userId, decodeURIComponent(code)).catch((e) => { if (e instanceof Refused) return null; throw e; });
  if (!v) notFound();
  const b = v.brief, feeBps = env().PLATFORM_FEE_BPS;
  return (
    <>
      {(v.state === "open" || v.state === "quoted") && <KeepFresh seconds={30} />}
      <Seen path={`/designer/requests/${b.code}`} />
      <header className="pt-8 pb-7"><p className="figures text-sm text-ash">Brief {b.code} from {b.customer}, {when(b.at)}</p><h1 className="mt-1 max-w-4xl text-3xl break-words">{b.title}</h1></header>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0">
          <BriefFiles files={v.files} closed={v.filesOpen ? null : v.state === "hired" ? "The customer’s photos and files closed when this project ended." : "The customer’s photos and files are only open to designers who can still take the job."} />
          <Prose className="mt-8 text-lg" text={b.description} />
          <Specs className="mt-7 max-w-2xl" rows={[
            ["Kind of job", KIND[b.kind]], ["Kind of work", b.sort], ...(b.whatBroke && b.whatBroke !== b.description ? [["What broke", b.whatBroke] as [string, ReactNode]] : []), ...(b.productModel ? [["Came off", b.productModel] as [string, ReactNode]] : []),
            ["Sizes given", b.measurements ?? (v.threadId && (v.state === "open" || v.state === "quoted") ? "None yet. Ask for them below." : "None")], ["Needed", URGENCY[b.urgency]], ["Budget", b.budgetCents ? `About ${moneyShort(b.budgetCents)}` : "Not given"],
          ]} />
          {v.threadId && (v.filesOpen || v.talked) && (
            <section id="messages" className="mt-14 scroll-mt-6 border-t-2 border-ink pt-5">
              <h2 className="mb-5 text-xl">Messages with {b.customer}</h2>
              <Thread here={`/designer/requests/${b.code}`} page={(await searchParams).messages} threadId={v.threadId} empty={v.state === "hired" ? "Nothing yet." : `Nothing yet. If a size or a photo is missing, ask ${b.customer} here before you quote.`} />
            </section>
          )}
        </div>
        <aside className="order-first lg:order-none">
          <div className="sheet sheet-flush p-5 sm:p-7 lg:sticky lg:top-6" style={matStyle(v.designer.mat)}>
            {v.state === "open" && <><h2 className="mb-5 text-2xl">Quote for {b.customer}</h2><QuoteForm code={b.code} customer={b.customer} feeBps={feeBps} wage={casualWage()} /><div className="mt-3"><Pass code={b.code} /></div><p className="mt-3 text-sm text-ash">If you cannot take it, please pass, so {b.customer} can ask somebody else. After {POLICY.designerDays} days we suggest that anyway, and you can still quote.</p></>}
            {v.state === "quoted" && v.quote && (
              <>
                <h2 className="text-2xl">You quoted {moneyShort(v.quote.priceCents)}</h2>
                <p className="mt-2 text-sm text-ash">Sent {when(v.quote.at)}. {b.customer} pays the full amount to accept it, and then you can start.</p>
                <Specs className="mt-3" rows={[["Ready in", count(v.quote.deliveryDays, "day")], ["Rounds of changes", v.quote.revisions ? String(v.quote.revisions) : "None included"]]} />
                <Prose className="mt-4 text-base" text={v.quote.scope} />
                <SentQuote code={b.code} customer={b.customer} feeBps={feeBps} wage={casualWage()} quote={v.quote} />
                <div className="mt-1"><Pass code={b.code} quoted /></div>
              </>
            )}
            {v.state === "hired" && (v.filesOpen
              ? <><h2 className="text-2xl">You are hired</h2><p className="mt-3">{b.customer} accepted your quote and has paid.</p><Link href={`/designer/projects/${v.projectCode}`} className="btn btn-go mt-6">Open the project</Link></>
              : <><h2 className="text-2xl">This project is over</h2><p className="mt-3">What you sent and what you were paid are on its own page.</p><Link href={`/designer/projects/${v.projectCode}`} className="btn btn-plain mt-6">Open the project</Link></>)}
            {v.state === "closed" && <><h2 className="text-2xl">{v.dropped ? "No longer needed" : "This one has gone"}</h2><p className="mt-3">{b.customer} {v.dropped ? "closed this brief" : "chose another designer"}. {v.quote ? "Your quote is closed and nothing is owed either way." : ""}</p><Link href="/designer" className="btn btn-plain mt-6">Back to your briefs</Link></>}
            {v.state === "away" && <><h2 className="text-2xl">You cannot quote right now</h2><p className="mt-3">{v.designer.status === "suspended" ? "Your profile is suspended, so customers cannot hire you." : "We have not finished checking your profile."} {b.customer} can see that you are not available and can ask somebody else.</p><Link href="/designer" className="btn btn-plain mt-6">Back to your briefs</Link></>}
            {v.state === "passed" && <><h2 className="text-2xl">You passed on this one</h2><p className="mt-3">{b.customer} can see that you are not able to take it.</p><div className="mt-6"><Pass code={b.code} undo /></div></>}
          </div>
        </aside>
      </div>
    </>
  );
}
