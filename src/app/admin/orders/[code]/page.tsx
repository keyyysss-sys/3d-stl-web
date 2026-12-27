import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { addNote, closeReport, finishOrder, lookAgain, refund } from "@/app/actions/staff";
import { cx } from "@/lib/cx";
import { count, date, day, duration, grams, km, money, size, when } from "@/lib/format";
import { staffOrder, type StaffOrder } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { titles } from "@/server/orders/parcel";
import { Docket, Notice, Prose, Said, Specs, Status, type Tone } from "@/ui/bits";
import { KeepFresh } from "@/ui/keep-fresh";
import { one } from "@/ui/searched";
import { DETAIL, plain, STRENGTH } from "@/ui/words";
import { Act } from "../../act";
import { Actions, because, OrderStatusTag, OwedRefund, pageOf, RefundActions, Table } from "../../parts";

export const metadata: Metadata = { title: "Order" };
export default function Page(p: PageProps<"/admin/orders/[code]">) {
  return <Suspense fallback={<div className="hold mt-10 h-[80vh]" />}><Order {...p} /></Suspense>;
}

const WHO: Record<StaffOrder["events"][number]["actor"], string> = { customer: "Customer", maker: "Maker", designer: "Designer", staff: "Our team", system: "Automatic" };
const OFFER: Record<StaffOrder["offers"][number]["status"], [Tone, string]> = { offered: ["wait", "Waiting for an answer"], accepted: ["on", "Took the job"], declined: ["off", "Said no"], expired: ["off", "Did not answer"], withdrawn: ["off", "Taken back"], cancelled_by_maker: ["off", "Pulled out"], fulfilled: ["on", "Finished"] };
const PAID: Record<NonNullable<StaffOrder["payment"]>["status"], string> = { pending: "Not paid", succeeded: "Paid", partially_refunded: "Part refunded", refunded: "Refunded", failed: "Failed", expired: "Never paid" };
const SENT: Record<Exclude<NonNullable<StaffOrder["transfer"]>["status"], "reversed">, string> = { pending: "On its way", blocked: "Held", paid: "Sent", failed: "Failed" };
const BACK: Record<StaffOrder["refunds"][number]["status"], string> = { requested: "asked for", approved: "on its way", processing: "on its way", succeeded: "returned", failed: "did not go through", declined: "turned down" };

async function Order({ params, searchParams }: PageProps<"/admin/orders/[code]">) {
  const { user } = await requireStaff(), v = await staffOrder((await params).code, pageOf(one((await searchParams).messages)));
  if (!v) notFound();
  const { order: o, part, who, payment, transfer } = v, boss = user.role === "admin", print = o.kind === "print", worker = print ? "maker" : "designer", stopped = ["cancelled", "refunded"].includes(o.status);
  const asked = v.refunds.find((r) => r.status === "requested"), held = v.reports.filter((r) => r.status === "open"), dispute = v.disputes.find((d) => !["won", "warning_closed", "prevented"].includes(d.status) && !d.decision), openRefund = v.refunds.some((r) => ["requested", "approved", "processing"].includes(r.status)), owed = v.refunds.filter((r) => r.owed);
  const canMoveOn = print && ["finding_maker", "needs_customer", "waitlisted", "accepted", "printing"].includes(o.status) && !held.length && v.stuck?.why !== "theirs", byHand = part?.basis === "manual", canFinish = print && ["ready", "dispatched", "delivered"].includes(o.status) && !openRefund && !owed.length && !dispute, canRefund = !!payment && payment.status !== "pending" && o.status !== "refunded" && v.leftCents > 0 && !openRefund && !owed.length;
  return (
    <>
      {v.refunds.some((r) => ["approved", "processing"].includes(r.status)) && <KeepFresh seconds={4} />}
      <header className="mt-10 border-b-2 border-ink pb-5">
        <p className="text-sm"><Link href="/admin/orders" className="link">All orders</Link></p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2"><h1 className="text-2xl">{o.title}</h1><OrderStatusTag status={o.status} /></div>
        <p className="figures mt-1 text-ash">{o.code}, {o.placedAt ? `placed ${when(o.placedAt)}` : "never paid for"}{v.siblings.length > 0 && <>, paid together with {v.siblings.map((s, i) => <span key={s.code}>{i > 0 && ", "}<Link href={`/admin/orders/${s.code}`} className="link">{s.title}</Link>{o.parcelId && s.parcelId === o.parcelId && " (same parcel)"}</span>)}</>}</p>
      </header>

      {(asked || owed.length > 0 || held.length > 0 || dispute) && (
        <div className="mt-6 grid gap-4">
          {held.map((r) => (
            <Notice key={r.id} tone="problem" title="On hold: someone says this should not be printed">
              <p>{r.reason} Reported {when(r.at)}. Look at the file, then decide.</p>
              <Actions>
                <Act action={closeReport} send={{ id: r.id, actioned: "0" }} label="It is fine to print" busy="Releasing" ask="Send this back out to makers?" yes="Yes, find a maker" />
                {boss ? canRefund && <Act action={refund} send={{ id: o.id, amount: (v.leftCents / 100).toFixed(2) }} label="Refuse it and refund" busy="Refunding" danger fields={[{ kind: "note", name: "note", label: "What should we tell the customer?" }]} yes={`Refund ${money(v.leftCents)}`} /> : <span>An administrator can refuse it and refund the customer.</span>}
              </Actions>
            </Notice>
          ))}
          {asked && (
            <Notice tone="problem" title="The customer reported a problem">
              <Prose text={asked.reason} className="mt-1" />
              <p className="mt-2">Asked {when(asked.createdAt)}. The {worker} is not paid until you answer.</p>
              {boss ? (
                <Actions>
                  <RefundActions orderId={o.id} asked={asked.id} leftCents={v.leftCents} partOk={v.partOk} />
                </Actions>
              ) : <p className="mt-2">Only an administrator can answer this. You can add a note for them below.</p>}
            </Notice>
          )}
          {owed.map((r) => (
            <Notice key={r.id} tone="problem" title={`A refund of ${money(r.amountCents)} did not go through`}>
              <p>{r.error && `${because(r.error)} `}The customer is still owed this{v.share.providerCents > (transfer?.sentCents ?? 0) && `, and the ${worker} is not paid until it is settled`}.</p>
              {boss ? <OwedRefund id={r.id} cents={r.amountCents} /> : <p className="mt-2">Only an administrator can send it again.</p>}
            </Notice>
          ))}
          {dispute && <Notice tone="problem" title={dispute.status === "lost" ? "The bank took this payment back" : "The customer disputed this with their bank"}><p>{money(dispute.amountCents)}, {dispute.reason.replaceAll("_", " ")}. <Link href="/admin/money#disputes" className="link">Go to disputes</Link></p></Notice>}
        </div>
      )}

      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-12">
          <section aria-labelledby="history">
            <h2 id="history" className="mb-3 text-xl">History</h2>
            <ol className="border-t-2 border-ink text-sm">
              {v.events.map((e) => (
                <li key={e.id} className="grid gap-x-6 gap-y-0.5 border-b border-line py-3 sm:grid-cols-[9.5rem_1fr]">
                  <span className="figures text-ash">{when(e.at)}<span className="block">{e.actor === "staff" && e.who ? e.who : WHO[e.actor]}</span></span>
                  <span>{e.message}{!e.shown && <span className="ml-2 inline-block align-middle"><Status tone="off">Staff only</Status></span>}</span>
                </li>
              ))}
            </ol>
            <Actions><Act action={addNote} send={{ id: o.id }} label="Add a note" busy="Saving" fields={[{ kind: "note", name: "note", label: "Note" }, { kind: "tick", name: "visible", label: "Show this to the customer", hint: "Left empty, only staff can read it." }]} yes="Save note" /></Actions>
          </section>

          {print && (
            <section aria-labelledby="offers">
              <h2 id="offers" className="mb-3 text-xl">Who we asked</h2>
              {v.offers.length ? (
                <Table label="Makers we asked" min="min-w-[36rem]">
                  <thead><tr><th>Maker</th><th>Answer</th><th>Asked</th><th className="text-right!">They earn</th></tr></thead>
                  <tbody>{v.offers.map((a) => <tr key={a.id}><td><Link href={`/admin/people/${a.userId}`} className="link font-bold">{a.maker}</Link><span className="block text-ash">{a.suburb}{a.km !== null && `, ${km(a.km).toLowerCase()} away`}. {a.printer}</span></td><td><Status tone={OFFER[a.status][0]}>{OFFER[a.status][1]}</Status>{a.reason && <span className="mt-1 block text-ash">{a.reason}</span>}</td><td className="figures whitespace-nowrap">{when(a.at)}<span className="block text-ash">{a.respondedAt ? `Answered ${when(a.respondedAt)}` : `Until ${when(a.respondBy)}`}</span></td><td className="figures text-right">{money(a.earningsCents)}</td></tr>)}</tbody>
                </Table>
              ) : <p className="text-ash">Nobody yet.</p>}
              {v.stuck?.why === "theirs" && <p className="mt-4 text-sm">{v.stuck.maker} worked out this price by hand and cannot take it, so nobody else can. The customer has been asked to cancel it for a full refund.</p>}
              {canMoveOn && byHand && <Actions><Act action={lookAgain} send={{ id: o.id }} label={who ? "Take it back" : "Ask the maker again"} busy="Saving" ask={who ? `Take this off ${who.name}? They worked the price out by hand, so nobody else can take it on. The customer is told to cancel it for a full refund.` : "Ask the same maker again? They worked the price out by hand, so nobody else can take it on."} yes={who ? "Yes, take it back" : "Yes, ask again"} /></Actions>}
              {canMoveOn && !byHand && <Actions><Act action={lookAgain} send={{ id: o.id }} label="Find another maker" busy="Looking" ask={`${who ? `Take this off ${who.name} and ask the next maker? ${who.name} will be told to stop.` : "Start asking makers again? People who already said no are left out."}${v.prints > 1 ? ` It moves together with ${titles(v.parcel)}, in the same parcel.` : ""}`} yes="Yes, find another" /></Actions>}
            </section>
          )}

          {v.request && (
            <section aria-labelledby="brief">
              <h2 id="brief" className="mb-3 text-xl">What was agreed</h2>
              <p className="figures text-sm text-ash">Brief {v.request.code}, {count(v.request.revisions, "round")} of changes included</p>
              <h3 className="mt-4 text-base">Quote</h3><Prose text={v.request.scope} className="mt-1" />
              <h3 className="mt-4 text-base">Brief</h3><Prose text={v.request.description} className="mt-1" />
            </section>
          )}

          <section aria-labelledby="talk">
            <h2 id="talk" className="mb-3 scroll-mt-6 text-xl">Messages</h2>
            {v.messages.length < v.talk.total && (
              <p className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                Messages {v.talk.first} to {v.talk.first + v.messages.length - 1} of {v.talk.total}.
                {v.talk.first > 1 && <Link href={`/admin/orders/${o.code}?messages=${v.talk.page + 1}#talk`} className="link">Show earlier messages</Link>}
                {v.talk.page > 1 && <Link href={`/admin/orders/${o.code}?messages=${v.talk.page - 1}#talk`} className="link">Show newer messages</Link>}
              </p>
            )}
            {v.messages.length ? (
              <ol className="border-t-2 border-ink text-sm">{v.messages.map((m) => <li key={m.id} className="grid gap-x-6 gap-y-0.5 border-b border-line py-3 sm:grid-cols-[9.5rem_1fr]"><span className="figures text-ash">{when(m.at)}<span className="block">{m.sender === "customer" ? o.customerName : (who?.name ?? WHO[m.sender])}</span></span><div><p className="whitespace-pre-line">{m.body}</p>{m.files.map((f) => <a key={f.id} href={`/api/files/${f.id}`} className="link mr-4 inline-block">{f.name}</a>)}</div></li>)}</ol>
            ) : <p className="text-ash">Nobody has written anything.</p>}
          </section>

          <section aria-labelledby="mail">
            <h2 id="mail" className="mb-3 text-xl">Emails about this order</h2>
            {!v.emails.length && <p className="text-ash">None yet.</p>}
            <ul className={cx("text-sm", v.emails.length > 0 && "border-t-2 border-ink")}>{v.emails.map((e) => <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-line py-2.5"><span><Link href={`/admin/system?email=${e.id}#email`} className="link">{e.subject}</Link><span className="block text-ash">To {e.to}, {when(e.at)}</span></span><Status tone={["failed", "bounced"].includes(e.status) ? "problem" : e.status === "held" ? "wait" : "off"}>{e.status === "held" ? "Held" : e.status}</Status></li>)}</ul>
          </section>
        </div>

        <aside className="grid grid-cols-[minmax(0,1fr)] content-start gap-10">
          <section aria-labelledby="paid" className="sheet sheet-flush p-6">
            <h2 id="paid" className="mb-3 text-lg">Money</h2>
            <Docket totalCents={o.totalCents} totalLabel="Customer pays" lines={print ? [{ label: "Printing", cents: o.price.itemsCents }, { label: o.price.shippingLabel || "Delivery", cents: o.price.shippingCents, zero: o.delivery === "ship" ? "Included" : undefined }] : [{ label: "Design work", cents: o.totalCents }]} />
            <Specs className="mt-4" rows={[
              ["Payment", payment ? `${PAID[payment.status]}${payment.provider === "simulated" ? " (test, no money moved)" : payment.livemode ? "" : " (Stripe test mode)"}` : "None"],
              ...(v.refundedCents ? [["Refunded", money(v.refundedCents)] as [string, string]] : []),
              ["Our commission", money(v.share.commissionCents)], [`The ${worker} earns`, money(v.share.providerCents)],
              ["Sent to them", !transfer ? (stopped ? "Nothing" : "When the order finishes") : transfer.sentCents > transfer.amountCents ? `${money(transfer.sentCents)}, and ${money(transfer.sentCents - transfer.amountCents)} of it has to come back` : transfer.status === "reversed" ? (transfer.providerTransferId ? "All taken back" : "Nothing, it was refunded first") : `${SENT[transfer.status]}, ${money(transfer.amountCents)}`],
              ...(payment?.provider === "stripe" && payment.paymentIntentId ? [["Stripe", <a key="s" className="link" target="_blank" rel="noreferrer noopener" href={`https://dashboard.stripe.com/${payment.livemode ? "" : "test/"}payments/${payment.paymentIntentId}`}>Open the payment</a>] as [string, React.ReactNode]] : []),
            ]} />
            {(transfer?.error ?? transfer?.blockedReason) && <p className="mt-3 text-sm">{transfer?.error ? <>{because(transfer.error)} <Link className="link" href={`/admin/money#${transfer.sentCents > transfer.amountCents ? "over" : "owed"}`}>See it on the money page</Link></> : transfer?.blockedReason}</p>}
            {v.leftCents + v.refundedCents < o.totalCents && <p className="mt-3 text-sm">{money(o.totalCents - v.refundedCents - v.leftCents)} of this is postage for the whole parcel. If you refund this print before it is posted, that stays with {titles(v.parcel)}.</p>}
            {boss ? (canRefund || canFinish) && (
              <Actions>
                {canRefund && !asked && <RefundActions orderId={o.id} leftCents={v.leftCents} partOk={v.partOk} />}
                {canFinish && <Act action={finishOrder} send={{ id: o.id }} label={`Finish and pay the ${worker}`} busy="Finishing" fields={[{ kind: "note", name: "note", label: "Why now?", hint: "For example, tracking shows it was delivered. The customer sees this." }]} yes="Finish the order" />}
              </Actions>
            ) : <p className="mt-4 text-sm text-ash">Refunds and payments need an administrator.</p>}
            {v.refunds.length > 0 && <ul className="mt-5 border-t border-line text-sm">{v.refunds.toReversed().map((r) => <li key={r.id} className="border-b border-line py-2.5"><b className="figures">{money(r.amountCents)}</b> {BACK[r.status]}, {date(r.createdAt)}{r.decisionNote && <span className="block text-ash">{r.decisionNote}</span>}{r.error && <span className="block text-stop">{because(r.error)}</span>}</li>)}</ul>}
          </section>

          <section aria-labelledby="people">
            <h2 id="people" className="mb-2 text-lg">People</h2>
            <Specs rows={[
              ["Customer", v.account ? <Link key="c" href={`/admin/people/${v.account.id}`} className="link">{o.customerName}</Link> : `${o.customerName} (guest)`], ["Email", <span key="e" className="break-all">{o.email}</span>],
              ...(o.shipTo ? [["Post to", `${o.shipTo.line1}${o.shipTo.line2 ? `, ${o.shipTo.line2}` : ""}, ${o.shipTo.suburb} ${o.shipTo.state} ${o.shipTo.postcode}`] as [string, string]] : print ? [["Delivery", "Collecting it"] as [string, string]] : []),
              [print ? "Maker" : "Designer", who ? <Link key="w" href={`/admin/people/${who.userId}`} className="link">{who.name}</Link> : stopped ? "Nobody" : "Nobody yet"],
              ...(who ? [["Their email", <span key="we" className="break-all">{who.email}</span>] as [string, React.ReactNode]] : []),
            ]} />
          </section>

          {print && (
            <section aria-labelledby="dates">
              <h2 id="dates" className="mb-2 text-lg">Dates</h2>
              <Specs rows={[[o.delivery === "ship" ? "Post by" : "Ready by", o.dispatchBy ? day(o.dispatchBy) : "Not set"], ...(o.delivery === "ship" ? [["Expected", o.arriveFrom && o.arriveTo ? `${day(o.arriveFrom)} to ${day(o.arriveTo)}` : "Not set"] as [string, string]] : []), ...(o.dispatchedAt ? [["Posted", when(o.dispatchedAt)] as [string, string]] : []), ...(o.carrier ? [["Tracking", o.trackingUrl ? <a key="t" href={o.trackingUrl} target="_blank" rel="noreferrer noopener" className="link">{o.carrier} {o.trackingNumber}</a> : `${o.carrier} ${o.trackingNumber ?? "without tracking"}`] as [string, React.ReactNode]] : []), ...(o.deliveredAt ? [["Delivered", when(o.deliveredAt)] as [string, string]] : [])]} />
            </section>
          )}

          {part && (
            <section aria-labelledby="part">
              <h2 id="part" className="mb-2 text-lg">The part</h2>
              <Specs rows={[
                ["File", <a key="f" href={`/api/files/${part.fileId}`} className="link break-all">{part.filename}</a>], ...(part.x ? [["Size", size(part.x, part.y!, part.z!)] as [string, string]] : []), ["Copies", String(part.quantity)], ["Material", `${plain(part.material)}${part.colour ? `, ${part.colour.toLowerCase()}` : ""}`], ["Detail", DETAIL[part.quality]], ["Strength", STRENGTH[part.strength]], ["Supports", part.supports ? "Where needed" : "None"],
                ...(part.basis === "manual" ? [["Priced by", "The maker, by hand"] as [string, string]] : part.seconds ? [["One copy", `${duration(part.seconds)}, ${grams(part.grams ?? 0)}, ${part.layers} layers`] as [string, string], ["Priced with", <span key="p">OrcaSlicer {part.slicer}<span className="block text-xs text-ash">{part.profiles?.join(", ")}</span></span>] as [string, React.ReactNode]] : []),
              ]} />
              {part.basis === "manual" && <Said className="mt-4" said={{ customer: part.askNote, maker: part.makerNote ?? "" }} you="staff" />}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
