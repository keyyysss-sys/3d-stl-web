import Link from "@/ui/link";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { count, money } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { connections, funnel, takings, workload, type WorkKind } from "@/server/admin/queries";
import { requireStaff } from "@/server/auth/viewer";
import { auspostTrouble } from "@/server/delivery/auspost";
import { Status } from "@/ui/bits";
import { one } from "@/ui/searched";
import { viewOf, Views } from "./parts";

/** What each kind of waiting work is called, in the order it should be dealt with. */
const WORK: Record<WorkKind, { one: string; many: string; why: string; href: string }> = {
  worker: { one: "background task nobody is doing", many: "background tasks nobody is doing", why: "The worker has stopped or cannot keep up. Emails, payments and offers to makers wait for it.", href: "/admin/system#tasks" },
  disputes: { one: "card dispute", many: "card disputes", why: "Nobody is paid for these until they are settled.", href: "/admin/money#disputes" },
  refunds: { one: "refund to sort out", many: "refunds to sort out", why: "The customer and the maker are both waiting.", href: "/admin/money#refunds" },
  held: { one: "file a maker would not print", many: "files makers would not print", why: "The order is on hold until you decide.", href: "/admin/reports#open" },
  late: { one: "order past its posting date", many: "orders past their posting date", why: "Message the maker or move the job.", href: "/admin/orders?show=late" },
  stuck: { one: "order without a maker", many: "orders without a maker", why: "Paid for, and nobody has it.", href: "/admin/orders?show=stuck" },
  makers: { one: "new maker to check", many: "new makers to check", why: "They cannot take jobs yet.", href: "/admin/checks#makers" },
  printers: { one: "printer to check", many: "printers to check", why: "Added by makers who are already live.", href: "/admin/checks#printers" },
  designers: { one: "new designer to check", many: "new designers to check", why: "They cannot be hired yet.", href: "/admin/checks#designers" },
  designs: { one: "design to check", many: "designs to check", why: "Not listed until someone has looked.", href: "/admin/designs" },
  reports: { one: "report about a review or design", many: "reports about reviews or designs", why: "Sent in by people using the site.", href: "/admin/reports#open" },
  transfers: { one: "payment to a maker or designer that failed", many: "payments to makers or designers that failed", why: "We owe this money.", href: "/admin/money#owed" },
  takebacks: { one: "payment we could not take back", many: "payments we could not take back", why: "The customer was refunded, and someone still has too much.", href: "/admin/money#over" },
  old: { one: "order paid for months ago and still open", many: "orders paid for months ago and still open", why: "Stripe lets us hold a customer’s money for 90 days. Finish or refund these.", href: "/admin/orders?show=old" },
  jobs: { one: "background task that gave up", many: "background tasks that gave up", why: "Usually fixed by running it again.", href: "/admin/system#tasks" },
  emails: { one: "email that did not arrive", many: "emails that did not arrive", why: "In the last two weeks.", href: "/admin/system?show=failed#email" },
  unpaid: { one: "payment waiting for bank details", many: "payments waiting for bank details", why: "The maker or designer has to finish their payout setup.", href: "/admin/money#owed" },
  payouts: { one: "bank transfer that bounced", many: "bank transfers that bounced", why: "The person paid needs to fix their bank details.", href: "/admin/money#bank" },
};
const DAYS = { "7": "7 days", "30": "30 days", "90": "90 days" } as const;

export default function Page(p: PageProps<"/admin">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Overview {...p} /></Suspense>;
}

async function Overview({ searchParams }: PageProps<"/admin">) {
  await requireStaff();
  const show = viewOf(DAYS, one((await searchParams).show), "30"), days = Number(show);
  const [work, money30] = await Promise.all([workload(), takings(days)]);
  const waiting = work.filter((w) => w.n);
  return (
    <>
      <h1 className="sr-only">To do</h1>
      <section aria-labelledby="todo" className="sheet sheet-flush mt-10 px-4 pt-5 pb-3 sm:px-7 sm:pt-7" style={matStyle("black")}>
          <h2 id="todo" className="border-b-2 border-ink pb-3 text-2xl">{waiting.length ? "Waiting for us" : "Nothing is waiting"}</h2>
          {waiting.length ? (
            <ul>
              {waiting.map((w, i) => (
                <li key={w.kind} className="border-b border-line last:border-0">
                  <Link href={WORK[w.kind].href} className="group grid grid-cols-[3.25rem_1fr] items-center gap-x-4 py-3 sm:grid-cols-[4.5rem_1fr_auto] sm:gap-x-6">
                    <span className={cx("figures grid h-11 place-items-center rounded-control text-xl font-extrabold tracking-tight", i ? "border-2 border-ink" : "bg-go text-ink")}>{w.n}</span>
                    <span><span className="text-lg leading-snug font-extrabold tracking-tight group-hover:underline sm:text-xl">{w.n === 1 ? WORK[w.kind].one : WORK[w.kind].many}</span><span className="block text-sm text-ash">{WORK[w.kind].why}</span></span>
                    <span className="col-start-2 text-sm text-ash sm:col-start-3 sm:text-right">{w.hours !== null && `Oldest: ${ago(w.hours)}`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="py-5">Orders are moving, everyone new has been checked, and no money is held up.</p>}
      </section>

      <div className="mt-14 flex flex-wrap items-end justify-between gap-x-10 gap-y-2 border-b-2 border-ink pb-2">
        <h2 className="text-xl">How it is going</h2>
        <Views label="How far back" base="/admin" views={DAYS} at={show} />
      </div>
      <Takings t={money30} />
      <Suspense fallback={<div className="hold mt-14 h-96" />}><Funnel days={days} /></Suspense>
      <Connections />
    </>
  );
}

const ago = (hours: number) => (hours < 1 ? "under an hour" : hours < 48 ? count(hours, "hour") : count(Math.floor(hours / 24), "day"));

function Takings({ t }: { t: Awaited<ReturnType<typeof takings>> }) {
  const test = Number(t.simulated), rows: [string, string][] = [["Orders placed", t.orders], ["Paid by customers", money(Number(t.paid))], ["Given back", money(Number(t.refunded))], ["Our commission", money(Number(t.commission))]];
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-6 pt-6 lg:grid-cols-4">{rows.map(([k, v]) => <div key={k}><dt className="text-sm text-ash">{k}</dt><dd className="text-2xl font-extrabold tracking-tight">{v}</dd></div>)}</dl>
      <p className="mt-4 max-w-prose text-sm text-ash">{test > 0 && `Test payments worth ${money(test)} are left out. No money moved for those. `}Stripe’s own fees come out of our commission and are shown in the Stripe dashboard.</p>
    </>
  );
}

const JOURNEYS: { id: string; title: string; steps: [string, string][] }[] = [
  { id: "design", title: "Printing a listed design", steps: [["design_view", "Looked at a design"], ["print_design", "Asked for it"], ["quote_priced", "Saw the price"], ["checkout_start", "Went to pay"], ["paid", "Paid"]] },
  { id: "upload", title: "Printing their own file", steps: [["upload_start", "Started an upload"], ["upload_done", "File arrived"], ["quote_priced", "Saw the price"], ["checkout_start", "Went to pay"], ["paid", "Paid"]] },
  { id: "brief", title: "Having something designed", steps: [["brief_start", "Opened the form"], ["brief_sent", "Sent the brief"], ["proposal_accepted", "Chose a quote"], ["paid", "Paid"]] },
  { id: "sell", title: "Joining as a maker", steps: [["landing", "Read the page"], ["sell_start", "Started signing up"], ["sell_submitted", "Sent it for checking"]] },
  { id: "offer", title: "Joining as a designer", steps: [["landing", "Read the page"], ["sell_start", "Started signing up"], ["sell_submitted", "Sent it for checking"]] },
];

/** Reads every step of every visitor, which takes seconds once there are millions. Nobody decides anything on the last few minutes of it. */
async function counted(days: number) {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  return funnel(days);
}

/** How many visits reached each step. Bars share a scale inside one journey only. */
async function Funnel({ days }: { days: number }) {
  const rows = await counted(days);
  return (
    <section aria-labelledby="stop" className="mt-14">
      <h2 id="stop" className="text-xl">Where people stop</h2>
      <p className="mt-1 max-w-prose text-sm text-ash">Each visit is counted once a step, and somebody who uploads, asks or buys once a browser. We record the step, not who it was. People whose browser asks not to be tracked are left out of the steps where people only look. These numbers can be up to 15 minutes old.</p>
      <div className="mt-6 grid gap-x-12 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
        {JOURNEYS.map((j) => {
          const n = j.steps.map(([e]) => Number(rows.find((r) => r.journey === j.id && r.event === e)?.visitors ?? 0)), most = Math.max(...n, 1), first = n.find((x) => x) ?? 0, last = n[n.length - 1];
          return (
            <table key={j.id} className="w-full text-sm">
              <caption className="border-b-2 border-ink pb-2 text-left"><b className="block text-base">{j.title}</b><span className="text-ash">{first ? `${last} of ${first} got to the end` : "Nobody yet"}</span></caption>
              <thead className="sr-only"><tr><th>Step</th><th>People</th></tr></thead>
              <tbody>
                {j.steps.map(([e, say], i) => (
                  <tr key={e}><td className="w-full pt-2.5"><span className="block leading-tight">{say}</span><span aria-hidden className="mt-1.5 block h-2 rounded-r-[4px] bg-ink" style={{ width: `${Math.max((n[i] / most) * 100, n[i] ? 1.5 : 0)}%` }} /></td><td className="figures pt-2.5 pl-4 text-right align-bottom font-bold">{n[i]}</td></tr>
                ))}
              </tbody>
            </table>
          );
        })}
      </div>
    </section>
  );
}

/** Customers are not told when it is silent, because they still get the makers' own prices. So somebody has to be told here. */
async function PostAnswers() {
  const wrong = await auspostTrouble();
  return wrong ? <span className="block font-bold text-stop">It did not answer just now, so only makers’ own prices are offered. {wrong}</span> : <span className="block text-ash">It answered just now.</span>;
}

function Connections() {
  return (
    <section aria-labelledby="links" className="mt-14">
      <h2 id="links" className="text-xl">Outside services</h2>
      <ul className="mt-4 border-t-2 border-ink text-sm">
        {connections().map((c) => (
          <li key={c.name} className="grid gap-x-8 gap-y-1 border-b border-line py-3 md:grid-cols-[13rem_8rem_1fr]">
            <b>{c.name}</b><span><Status tone={c.on ? "on" : "off"}>{c.on ? "Set up" : "Not set up"}</Status></span>
            <span>{c.mode}{!c.on && <span className="block text-ash">Needs {c.needs}</span>}{c.on && c.name === "Australia Post" && <Suspense fallback={<span className="block text-ash">Asking it now</span>}><PostAnswers /></Suspense>}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 max-w-prose text-sm text-ash">“Set up” reads the settings only. Whether each one works shows here: Stripe under <Link className="link" href="/admin/money">Money</Link>, emails and Stripe’s messages under <Link className="link" href="/admin/system">System</Link>. Australia Post is asked each time you open this page.</p>
    </section>
  );
}
