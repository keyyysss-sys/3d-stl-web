import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { closeReport, decideDesign, moderate, refund } from "@/app/actions/staff";
import { cx } from "@/lib/cx";
import { date, money, when } from "@/lib/format";
import { reportsDesk } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { Status } from "@/ui/bits";
import { one } from "@/ui/searched";
import { Act } from "../act";
import { Actions, Find, None, pageOf, Pages, stillGoing, Title } from "../parts";

export const metadata: Metadata = { title: "Reviews and reports" };
export default function Page(p: PageProps<"/admin/reports">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Reports {...p} /></Suspense>;
}
const HIDE = { kind: "note", name: "note", label: "Which rule does it break?", hint: "Hiding a review because it is negative is not a reason. Only staff see this." } as const;

async function Reports({ searchParams }: PageProps<"/admin/reports">) {
  const { user } = await requireStaff(), s = await searchParams, q = one(s.q, 80), page = pageOf(one(s.page));
  const { open, reviews } = await reportsDesk({ q, page });
  return (
    <>
      <Title>Reviews and reports</Title>
      <section id="open" aria-labelledby="h-open" className="scroll-mt-6">
        <h2 id="h-open" className="mb-3 text-xl">Reports to answer</h2>
        {!open.length && <None>Nobody has reported anything.</None>}
        <ul className={cx(open.length > 0 && "border-t-2 border-ink")}>
          {open.map((r) => (
            <li key={r.id} className="border-b border-line py-5 text-sm">
              <h3 className="text-base">{r.order.code ? <>A maker would not print <Link href={`/admin/orders/${r.order.code}`} className="link">{r.order.title}</Link></> : r.design ? <>The design <Link href={`/designs/${r.design.slug}`} className="link">{r.design.title}</Link></> : <>A review of {r.review?.about}</>}</h3>
              <p className="text-ash">{r.reporter ?? "A visitor"}, {when(r.at)}</p>
              <p className="mt-2 max-w-prose">{r.reason}</p>
              {r.review?.id && <blockquote className="mt-3 max-w-prose border-l-[6px] border-ink bg-road py-2 pl-3">{r.review.rating} out of 5 from {r.review.author}. {r.review.body || "No words."}</blockquote>}
              <Actions>
                {r.order.id ? (
                  <>
                    <Act action={closeReport} send={{ id: r.id, actioned: "0" }} label="It is fine to print" busy="Releasing" ask="Send this back out to makers?" yes="Yes, find a maker" />
                    {user.role === "admin" ? <Act action={refund} send={{ id: r.order.id, amount: ((r.order.totalCents ?? 0) / 100).toFixed(2) }} label="Refuse it and refund" busy="Refunding" danger fields={[{ kind: "note", name: "note", label: "What should we tell the customer?" }]} yes={`Refund ${money(r.order.totalCents ?? 0)}`} /> : <span>Refusing it needs an administrator, because it sends a refund.</span>}
                  </>
                ) : (
                  <>
                    {r.review?.id && <Act action={moderate} send={{ id: r.review.id, hide: "1" }} label="Hide the review" busy="Hiding" fields={[HIDE]} />}
                    {r.design && r.design.status === "published" && <Act action={decideDesign} send={{ id: r.design.id, decision: "return" }} label="Take the design down" busy="Taking down" fields={[{ kind: "note", name: "note", label: "Why?", hint: `The person who listed it sees this.${stillGoing(r.design.unposted)}` }]} />}
                    <Act action={closeReport} send={{ id: r.id, actioned: "0" }} label="Leave it up" busy="Closing" />
                  </>
                )}
              </Actions>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="h-reviews" className="mt-14">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-3"><h2 id="h-reviews" className="text-xl">All reviews</h2><Find base="/admin/reports" q={q} label="Words, name or order" /></div>
        <p className="mb-3 max-w-prose text-sm text-ash">Only somebody whose order finished can leave one, and only once. Hiding a review takes it out of the rating too.</p>
        {!reviews.rows.length && <None>{q ? "No review matches that." : "No reviews yet."}</None>}
        <ul className={cx(reviews.rows.length > 0 && "border-t-2 border-ink")}>
          {reviews.rows.map((r) => (
            <li key={r.id} className="grid gap-x-8 gap-y-2 border-b border-line py-4 text-sm md:grid-cols-[12rem_1fr]">
              <div><b>{r.about}</b><span className="block text-ash">{date(r.at)}</span><Link href={`/admin/orders/${r.code}`} className="link figures">{r.code}</Link></div>
              <div>
                <p><b>{r.rating} out of 5</b> from {r.author} {r.status === "hidden" && <Status tone="off">Hidden</Status>}</p>
                {r.body && <p className="mt-1 max-w-prose">{r.body}</p>}
                <Actions>{r.status === "published" ? <Act action={moderate} send={{ id: r.id, hide: "1" }} label="Hide" busy="Hiding" look="quiet" fields={[HIDE]} /> : <Act action={moderate} send={{ id: r.id, hide: "0" }} label="Show it again" busy="Restoring" look="quiet" />}</Actions>
              </div>
            </li>
          ))}
        </ul>
        <Pages page={page} more={reviews.more} to={(n) => `/admin/reports?${new URLSearchParams({ ...(q && { q }), page: String(n) })}`} />
      </section>
    </>
  );
}
