import Link from "@/ui/link";
import { POLICY } from "@/config";
import { date, day, money, when } from "@/lib/format";
import type { earnings } from "@/server/orders/maker-view";
import { paymentMode } from "@/server/payments/driver";
import { Notice, Status, type Tone } from "./bits";
import { ConfirmFirst } from "./confirm-first";
import { PayoutButton } from "./payout-button";

type Data = Awaited<ReturnType<typeof earnings>>;
const NEEDS: Record<string, string> = { external_account: "a bank account", tos_acceptance: "your agreement to Stripe’s terms", "individual.verification.document": "a photo of your ID", "individual.dob": "your date of birth", "individual.address": "your address" };

const isReady = (a: Data["account"]) => !!a?.transfersActive && a.provider === paymentMode();

/** Whether we can pay someone, and the one button that fixes it if not. */
export function PayoutSetup({ e, page, back, again }: { e: Data; page: "maker" | "designer" | "sell" | "offer"; back: boolean; again: boolean }) {
  const mode = paymentMode(), a = e.account;
  const due = [...new Set((a?.requirementsDue ?? []).map((r) => Object.entries(NEEDS).find(([k]) => r.includes(k))?.[1] ?? "a few more details"))];
  return (mode === "off" ? <Notice title="You cannot set this up yet">Customers cannot order or pay yet, so there is nothing to send you. Finish the rest of your set-up, and come back here when orders open.</Notice> : e.toConfirm && !isReady(a) ? <Notice title="Confirm your email first"><ConfirmFirst email={e.toConfirm} /></Notice> : isReady(a) ? (
            <div className="border-[3px] border-ink p-5"><h2 className="text-lg">Payouts are set up</h2><p className="mt-2 text-sm">{a.payoutsActive ? "Money goes to your balance when a job finishes, then to your bank." : "Money goes to your balance when a job finishes. Your bank transfers are still being switched on."}</p>{mode === "simulated" ? <p className="mt-2 text-sm">This is a test site, so these payouts are simulated and no money moves.</p> : <div className="mt-3"><PayoutButton page={page} look="quiet">Change your details with Stripe</PayoutButton></div>}</div>
          ) : (
            <div className="sheet sheet-flush p-6">
              <h2 className="text-xl">{a ? "Finish setting up payouts" : "Tell us where to send your money"}</h2>
              <p className="mt-3 text-sm">{mode === "simulated" ? "This test site uses a stand-in for Stripe. No real details are asked for and no money moves." : "Stripe checks who you are and keeps your bank details. We never see them."}</p>
              {back && a && <p className="mt-3 text-sm font-bold">Stripe still needs {due.length ? due.join(", ") : "a moment to check your details"}.</p>}
              {again && <p className="mt-3 text-sm font-bold">That Stripe page had expired. Press the button to get a new one.</p>}
              <div className="mt-5"><PayoutButton page={page}>{a ? "Carry on with Stripe" : "Set up payouts"}</PayoutButton></div>
            </div>
          ));
}

type Pay = Pick<Data["rows"][number], "status" | "amountCents" | "sentCents" | "reason" | "paidAt">;

/** Where one job's pay has got to. A refund can come after they were paid, and then some or all of it has to go back. */
function whereItIs(t: Pay): [Tone, string, string | null] {
  if (t.sentCents > t.amountCents) return ["wait", "Going back", `You were paid ${money(t.sentCents)}. ${t.amountCents ? `${money(t.sentCents - t.amountCents)} of it` : "All of it"} goes back, because the customer got money back. Stripe takes it from your balance there.`];
  if (t.status === "paid") return ["on", "In your balance", null];
  if (t.status === "reversed") return ["off", "Nothing due", t.paidAt ? "The customer got their money back, so what you were paid went back too." : "The customer got their money back."];
  return t.status === "failed" ? ["problem", "Trying again", t.reason] : ["wait", t.status === "blocked" ? "On hold" : "On its way", t.reason];
}

/** The same in one line, for the page of a single job. */
export function PayLine({ t, page }: { t: Pay; page: "maker" | "designer" }) {
  const [, , why] = whereItIs(t);
  return <p className="mt-3 text-sm">{why ?? (t.status === "paid" ? `Sent to your payout balance${t.paidAt ? ` ${when(t.paidAt)}` : ""}.` : "On its way to your payout balance.")} <Link className="link" href={`/${page}/payouts`}>See your earnings</Link></p>;
}

/** Money for makers and designers: whether we can pay them, what is on its way, and what has arrived. */
export function Earnings({ e, page, back, again, job }: { e: Data; page: "maker" | "designer"; back: boolean; again: boolean; job: (code: string) => string }) {
  const ready = isReady(e.account);
  return (
    <>
      <h1 className="pt-9 text-2xl">Earnings</h1>
      <div className="mt-6 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <dl className="figures grid gap-y-5 border-y-2 border-ink py-5 sm:grid-cols-3">
            {([["Paid to you", e.paidCents, ""], ["Ready to send", e.stuckCents, e.stuckCents && !ready ? "Waiting for your bank details" : ""], ["In jobs under way", e.working.cents, e.working.n ? `Across ${e.working.n}` : ""]] as const).map(([k, v, note]) => <div key={k} className="sm:border-l sm:border-line sm:pl-6 sm:first:border-0 sm:first:pl-0"><dt className="text-sm text-ash">{k}</dt><dd className="mt-1 text-2xl font-extrabold tracking-tight">{money(v)}</dd>{note && <dd className="text-sm">{note}</dd>}</div>)}
          </dl>
          <h2 className="mt-10 text-xl">Job by job</h2>
          {e.rows.length ? (
            <table className="data mt-3"><thead><tr><th>Job</th><th className="hidden sm:table-cell">Commission</th><th className="text-right!">You</th><th>Where it is</th></tr></thead>
              <tbody>{e.rows.map((r) => {
                const [tone, state, why] = whereItIs(r);
                return <tr key={r.id}><td><Link className="link font-bold" href={job(r.code)}>{r.title}</Link><span className="figures block text-ash">{when(r.at)}</span></td><td className="figures hidden sm:table-cell">{money(r.commissionCents)}</td><td className="figures text-right font-bold">{money(r.amountCents)}</td><td><Status tone={tone}>{state}</Status>{why && <span className="mt-1 block max-w-64 text-ash">{why}</span>}</td></tr>;
              })}</tbody>
            </table>
          ) : <p className="mt-3 border-t-2 border-ink pt-4 text-ash">Nothing yet. Each finished job is listed here with what we kept and what you got.</p>}
          {e.bank.length > 0 && <><h2 className="mt-10 text-xl">Transfers to your bank</h2><table className="data mt-3"><thead><tr><th>Date</th><th>Amount</th><th>Status</th></tr></thead><tbody>{e.bank.map((b) => <tr key={b.id}><td className="figures">{b.arrivalDate ? day(b.arrivalDate) : date(b.createdAt)}</td><td className="figures font-bold">{money(b.amountCents)}</td><td><Status tone={b.status === "paid" ? "on" : b.status === "failed" ? "problem" : "wait"}>{b.status === "paid" ? "Arrived" : b.status === "failed" ? "Failed" : "On its way"}</Status>{b.failureMessage && <span className="mt-1 block text-sm">{b.failureMessage}</span>}</td></tr>)}</tbody></table></>}
        </div>
        <aside>
          <PayoutSetup e={e} page={page} back={back} again={again} />
          <p className="mt-6 text-sm text-ash">{page === "designer" ? `You are paid when the customer approves your files, or ${POLICY.designReviewDays} days after you send them if they say nothing.` : "You are paid when the customer says the job is right, or a few days after it should have arrived if they say nothing."} If they report a problem, the money waits until it is settled.</p>
        </aside>
      </div>
    </>
  );
}
