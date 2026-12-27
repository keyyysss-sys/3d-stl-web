import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { decideDispute } from "@/app/actions/staff";
import { cx } from "@/lib/cx";
import { date, money, when } from "@/lib/format";
import { moneyDesk } from "@/server/admin/desk";
import { halves } from "@/server/admin/earnings";
import { requireStaff } from "@/server/auth/viewer";
import { canPartRefund } from "@/server/payments/split";
import { Notice, Prose, Status } from "@/ui/bits";
import { Act } from "../act";
import { Actions, because, None, OrderStatusTag, OwedRefund, RefundActions, Table, Title, TryNow } from "../parts";
import { OurBalance } from "./balance";

export const metadata: Metadata = { title: "Money" };
export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Money /></Suspense>;
}

/** Stripe's own words for where a dispute is, said plainly. */
const DISPUTE: Record<string, string> = { warning_needs_response: "Early warning, answer it", warning_under_review: "Early warning, being looked at", warning_closed: "Early warning, closed", needs_response: "Needs our answer", under_review: "The bank is deciding", won: "We won", lost: "We lost", prevented: "Prevented" };
const BANK = { pending: "On its way", in_transit: "On its way", paid: "Arrived", failed: "Bounced", canceled: "Cancelled" } as const;

async function Money() {
  const { user } = await requireStaff(), boss = user.role === "admin";
  const { asked, disputes, owed, over, bank, ledger, wrong } = await moneyDesk();
  return (
    <>
      <Title>Money</Title>
      {!boss && <Notice className="mb-10">You can read everything here. Sending refunds and settling disputes needs an administrator.</Notice>}
      {wrong.length > 0 && (
        <Notice tone="problem" title="Our records do not agree" className="mb-10">
          <ul>{wrong.map((w, i) => <li key={i}>{w.problem}: {w.code ? <Link className="link" href={`/admin/orders/${w.code}`}>{w.code}</Link> : null} {w.detail}</li>)}</ul>
        </Notice>
      )}

      <section aria-labelledby="h-balance">
        <h2 id="h-balance" className="mb-3 text-xl">Our Stripe balance</h2>
        <Suspense fallback={<div className="hold h-28" />}><OurBalance /></Suspense>
      </section>

      <section id="refunds" aria-labelledby="h-refunds" className="mt-14 scroll-mt-6">
        <h2 id="h-refunds" className="mb-3 text-xl">Refunds to sort out</h2>
        {!asked.length && <None>Nobody is waiting for a refund.</None>}
        <ul className={cx(asked.length > 0 && "border-t-2 border-ink")}>
          {asked.map(({ r, code, title, kind, status, customer, totalCents, backCents, who }) => {
            const left = totalCents - backCents, worker = kind === "print" ? "maker" : "designer";
            return (
              <li key={r.id} className="border-b border-line py-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1"><h3 className="text-base"><Link href={`/admin/orders/${code}`} className="link">{title}</Link></h3><span className="figures text-sm text-ash">{code}, asked {when(r.createdAt)}</span></div>
                <p className="mt-1 text-sm">{customer} paid {money(totalCents)}{backCents > 0 && ` and has had ${money(backCents)} back`}. {who ? `The ${worker} is ${who}.` : `It has no ${worker}.`}</p>
                {r.status === "requested" ? <Prose text={r.reason} className="mt-2 max-w-2xl" />
                  : r.status === "failed" ? <><p className="mt-2 font-bold text-stop">A refund of {money(r.amountCents)} did not go through.</p>{r.error && <p className="text-sm">{because(r.error)}</p>}</>
                  : <p className="mt-2 max-w-prose">{r.providerRefundId ? `Stripe has had this refund of ${money(r.amountCents)} since ${when(r.updatedAt)} and has not sent it. That usually means our balance is too low.` : `This refund of ${money(r.amountCents)} has not left yet. Check that the worker is running.`}</p>}
                {boss && r.status === "requested" && <Actions><RefundActions orderId={r.orderId} asked={r.id} leftCents={left} partOk={canPartRefund({ kind, status })} /></Actions>}
                {boss && r.status === "failed" && <OwedRefund id={r.id} cents={r.amountCents} />}
              </li>
            );
          })}
        </ul>
      </section>

      <section id="disputes" aria-labelledby="h-disputes" className="mt-14 scroll-mt-6">
        <h2 id="h-disputes" className="mb-3 text-xl">Card disputes</h2>
        <p className="mb-3 max-w-prose text-sm text-ash">A dispute is when the customer asks their bank to take the money back. Answer it in the Stripe dashboard. We hold back the maker’s or designer’s pay until it is settled.</p>
        {!disputes.length && <None>There are no disputes.</None>}
        <ul className={cx(disputes.length > 0 && "border-t-2 border-ink")}>
          {disputes.map(({ d, intent, livemode, orders }) => {
            const over = ["won", "warning_closed", "prevented"].includes(d.status), undecided = d.status === "lost" && !d.decision;
            return (
              <li key={d.id} className="border-b border-line py-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2"><h3 className="figures text-base">{money(d.amountCents)}, {d.reason.replaceAll("_", " ")}</h3><Status tone={over || d.decision ? "off" : "problem"}>{DISPUTE[d.status] ?? d.status}</Status></div>
                <p className="mt-1">{orders?.map((o, i) => <span key={o.code}>{i > 0 && ", "}<Link href={`/admin/orders/${o.code}`} className="link">{o.title}</Link></span>)}</p>
                {d.evidenceDueBy && !over && d.status !== "lost" && <p className="mt-1 font-bold">Answer the bank by {when(d.evidenceDueBy)}</p>}
                {intent && <p className="mt-1"><a className="link" target="_blank" rel="noreferrer noopener" href={`https://dashboard.stripe.com/${livemode ? "" : "test/"}payments/${intent}`}>Open in Stripe</a></p>}
                {d.decision && <p className="mt-1 text-ash">{d.decision === "pay" ? "We chose to pay the maker or designer anyway." : "We chose not to pay the maker or designer."}{d.decidedAt && ` ${date(d.decidedAt)}.`}</p>}
                {undecided && (boss ? (
                  <>
                    <p className="mt-2 max-w-prose">The bank gave the money back to the customer. Decide whether the maker or designer is still paid. Paying them comes out of our own balance, and it covers every order in this payment.</p>
                    <Actions>
                      <Act action={decideDispute} send={{ id: d.id, pay: "1" }} label="Pay them anyway" busy="Saving" fields={[{ kind: "note", name: "note", label: "Why?", hint: "For example, tracking shows they delivered it. Only staff see this." }]} yes="Pay them" />
                      <Act action={decideDispute} send={{ id: d.id, pay: "0" }} label="Do not pay them" busy="Saving" danger fields={[{ kind: "note", name: "note", label: "Why?", hint: "Only staff see this." }]} yes="Do not pay them" />
                    </Actions>
                  </>
                ) : <p className="mt-2">An administrator has to decide whether the maker or designer is still paid.</p>)}
              </li>
            );
          })}
        </ul>
      </section>

      <section id="owed" aria-labelledby="h-owed" className="mt-14 scroll-mt-6">
        <h2 id="h-owed" className="mb-3 text-xl">Money we owe makers and designers</h2>
        {owed.length ? (
          <Table label="Payments waiting" min="min-w-[44rem]">
            <thead><tr><th>Who</th><th>For</th><th>Waiting because</th><th className="text-right!">Amount</th></tr></thead>
            <tbody>
              {owed.map(({ t, payee, payeeId, code, title }) => (
                <tr key={t.id}>
                  <td><Link className="link font-bold" href={`/admin/people/${payeeId}`}>{payee}</Link></td><td><Link className="link" href={`/admin/orders/${code}`}>{title}</Link></td>
                  <td>{t.status === "failed" ? <><Status tone="problem">Failed</Status><span className="mt-1 block max-w-prose">{t.error ? because(t.error) : "Stripe did not say why."} We try again every hour.</span>{boss && <Actions><TryNow orderId={t.orderId} /></Actions>}</> : t.status === "pending" ? "It is being sent now" : t.blockedReason}</td>
                  <td className="figures text-right">{money(t.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : <None>Everything that is due has been sent.</None>}
      </section>

      {over.length > 0 && (
        <section id="over" aria-labelledby="h-over" className="mt-14 scroll-mt-6">
          <h2 id="h-over" className="mb-3 text-xl">Money to take back</h2>
          <p className="mb-3 max-w-prose text-sm text-ash">These customers were refunded after the maker or designer had been paid. Stripe can only take money back while there is some in their payout balance.</p>
          <Table label="Money to take back" min="min-w-[44rem]">
            <thead><tr><th>Who</th><th>For</th><th>Where it is up to</th><th className="text-right!">Amount</th></tr></thead>
            <tbody>
              {over.map(({ t, payee, payeeId, code, title }) => (
                <tr key={t.id}>
                  <td><Link className="link font-bold" href={`/admin/people/${payeeId}`}>{payee}</Link></td><td><Link className="link" href={`/admin/orders/${code}`}>{title}</Link></td>
                  <td>{t.error ? <><Status tone="problem">Failed</Status><span className="mt-1 block max-w-prose">{because(t.error)} We try again every hour.</span>{boss && <Actions><TryNow orderId={t.orderId} /></Actions>}</> : "It is being taken back now"}</td>
                  <td className="figures text-right">{money(t.sentCents - t.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}

      <section id="bank" aria-labelledby="h-bank" className="mt-14 scroll-mt-6">
        <h2 id="h-bank" className="mb-3 text-xl">Transfers to their banks</h2>
        {bank.length ? (
          <Table label="Bank transfers" min="min-w-[36rem]">
            <thead><tr><th>Who</th><th>Status</th><th>Arrives</th><th className="text-right!">Amount</th></tr></thead>
            <tbody>{bank.map(({ p, payee, payeeId }) => <tr key={p.id}><td><Link className="link font-bold" href={`/admin/people/${payeeId}`}>{payee}</Link></td><td><Status tone={p.status === "failed" ? "problem" : p.status === "paid" ? "off" : "wait"}>{BANK[p.status as keyof typeof BANK] ?? p.status}</Status>{p.failureMessage && <span className="mt-1 block text-ash">{p.failureMessage}</span>}</td><td className="figures">{p.arrivalDate ? date(p.arrivalDate) : "Not known"}</td><td className="figures text-right">{money(p.amountCents)}</td></tr>)}</tbody>
          </Table>
        ) : <None>Stripe has not reported any yet.</None>}
      </section>

      <section aria-labelledby="h-ledger" className="mt-14">
        <h2 id="h-ledger" className="mb-3 text-xl">Latest payments</h2>
        {ledger.length ? (
          <Table label="Latest payments" min="min-w-[52rem]">
            <thead><tr><th>Order</th><th>Status</th><th>Made by</th><th className="text-right!">Paid</th><th className="text-right!">Given back</th><th className="text-right!">Commission</th><th className="text-right!">Sent on</th></tr></thead>
            <tbody>
              {ledger.map((o) => (
                <tr key={o.code}>
                  <td><Link className="link font-bold" href={`/admin/orders/${o.code}`}>{o.title}</Link><span className="figures block text-ash">{o.code}, {date(o.placedAt!)}{o.provider === "simulated" ? ", test payment" : !o.livemode ? ", Stripe test mode" : ""}</span></td>
                  <td><OrderStatusTag status={o.status} /></td><td>{o.who ?? <span className="text-ash">Nobody</span>}</td>
                  <td className="figures text-right">{money(o.totalCents)}</td><td className="figures text-right">{o.refundedCents ? money(o.refundedCents) : <span className="text-ash">None</span>}</td><td className="figures text-right">{o.status === "refunded" ? <span className="text-ash">None</span> : money(o.commissionCents)}</td>
                  <td className="figures text-right">{o.sentCents ? money(o.sentCents) : <span className="text-ash">{o.status === "refunded" ? "Nothing" : "Not yet"}</span>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : <None>No payments yet.</None>}
      </section>

      {boss && (
        <section id="tax" aria-labelledby="h-tax" className="mt-14 scroll-mt-6">
          <h2 id="h-tax" className="mb-3 text-xl">For the tax office</h2>
          <p className="mb-4 max-w-prose text-sm text-ash">What each maker and designer was paid, per quarter. Sites like this one have to report some of it twice a year: by 31 January for July to December, and by 31 July for January to June. Ask your accountant which rows have to go in. Test payments are left out.</p>
          <form action="/api/admin/earnings" className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1.5 text-sm font-bold">Period<select name="half" className="input w-72 max-w-full">{halves().map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}</select></label>
            <button className="btn btn-plain">Download the list</button>
          </form>
        </section>
      )}
    </>
  );
}
