import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { count, day, money, moneyShort, when } from "@/lib/format";
import { requireUser } from "@/server/auth/viewer";
import { studentOf } from "@/server/people/students";
import { designerWork, studioSetup, type AskedBrief, type DesignJob } from "@/server/requests/designer-view";
import { designerForUser } from "@/server/requests/service";
import { Notice, Status } from "@/ui/bits";
import { KeepFresh } from "@/ui/keep-fresh";
import { SchoolNote } from "@/ui/school-note";
import { Suspended } from "@/ui/suspended";
import { KIND, URGENCY } from "@/ui/words";

export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Work /></Suspense>;
}

async function Work() {
  const { userId } = await requireUser("/designer"), d = await designerForUser(userId);
  if (!d) redirect("/offer-design");
  const [{ asked, quoted, active, done, missed }, setup] = await Promise.all([designerWork(d), studioSetup(d, userId)]);
  const mine = active.filter((p) => p.status === "in_progress"), theirs = active.filter((p) => p.status === "delivered"), open = d.status === "active" && !d.pausedAt;
  return (
    <>
      <KeepFresh seconds={30} />
      <h1 className="sr-only">Briefs and projects</h1>
      <div className="mt-8 grid gap-3">
        {d.status === "draft" && <Notice title="You are not live yet">Finish your profile and send it to us for checking. <Link href="/offer-design/start" className="link font-bold">Carry on setting up</Link></Notice>}
        {d.status === "pending_review" && <Notice title="We are checking your profile">We look at every new designer by hand. Briefs will show up here once you are live.</Notice>}
        {d.status === "suspended" && <Suspended userId={userId} kind="designer" />}
        {d.status !== "draft" && <SchoolNote study={d.schoolEmail ? { email: d.schoolEmail, confirmed: !!studentOf(d) } : null} />}
        {d.status !== "draft" && !setup.payouts && <Notice title="Add your bank details">You can take work now, but we cannot pay you until this is done. <Link href="/designer/payouts" className="link font-bold">Set up payouts</Link></Notice>}
      </div>

      {asked.length > 0 && (
        <section className="mt-9" aria-labelledby="asked">
          <h2 id="asked" className="text-2xl">{asked.length === 1 ? "Someone wants a price from you" : `${asked.length} people want a price from you`}</h2>
          <ul className="mt-5 border-t-[3px] border-ink">{asked.map((b, i) => <Asked key={b.code} b={b} first={i === 0} />)}</ul>
        </section>
      )}

      <section className="mt-12" aria-labelledby="mine">
        <h2 id="mine" className="text-xl">To draw</h2>
        {mine.length ? <Jobs list={mine} due /> : <Nothing>{asked.length ? "When someone accepts your quote, the project moves here." : open ? "Nothing on your desk. When a customer sends you a brief, it appears here and we let you know." : "Nothing on your desk."}</Nothing>}
      </section>
      {theirs.length > 0 && <section className="mt-12" aria-labelledby="theirs"><h2 id="theirs" className="text-xl">With the customer to check</h2><Jobs list={theirs} /></section>}
      {quoted.length > 0 && (
        <section className="mt-12" aria-labelledby="quoted">
          <h2 id="quoted" className="text-xl">Quoted, waiting for an answer</h2>
          <table className="data mt-3">
            <thead><tr><th>Brief</th><th className="hidden sm:table-cell">You said</th><th className="hidden md:table-cell">Sent</th><th className="text-right!">Your price</th></tr></thead>
            <tbody>{quoted.map((b) => <tr key={b.code}><td><Link href={`/designer/requests/${b.code}`} className="link font-bold">{b.title}</Link><span className="figures block text-ash">{b.customer}, {b.sort.toLowerCase()}</span>{b.unread && <span className="mt-1 block"><Status>New message</Status></span>}</td><td className="hidden sm:table-cell">Ready in {count(b.days!, "day")}</td><td className="figures hidden md:table-cell">{when(b.quotedAt!)}</td><td className="figures text-right font-bold">{money(b.priceCents!)}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      {done.length > 0 && <section className="mt-12" aria-labelledby="done"><h2 id="done" className="text-xl">Finished</h2><Jobs list={done} finished /></section>}
      {missed.length > 0 && <details className="mt-12"><summary className="link w-fit cursor-pointer text-sm">{count(missed.length, "brief")} went to someone else</summary><ul className="mt-3 max-w-2xl border-t border-line text-sm">{missed.map((b) => <li key={b.code} className="flex justify-between gap-6 border-b border-line py-2.5"><Link className="link" href={`/designer/requests/${b.code}`}>{b.title}</Link><span className="figures text-ash">{b.priceCents ? `You quoted ${moneyShort(b.priceCents)}` : "Not quoted"}</span></li>)}</ul></details>}
    </>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="mt-3 max-w-prose border-t-2 border-ink pt-4 text-ash">{children}</p>;

/** A brief is mostly its photo, so the photo gets the room. */
function Asked({ b, first }: { b: AskedBrief; first: boolean }) {
  return (
    <li className="grid items-center gap-x-8 gap-y-4 border-b border-ink py-5 sm:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,1fr)_auto]">
      <Link href={`/designer/requests/${b.code}`} tabIndex={-1} aria-hidden className="block aspect-[4/3] overflow-hidden rounded-picture bg-road">
        {b.image
          // eslint-disable-next-line @next/next/no-img-element -- private file, served with the reader's cookie
          ? <img src={b.image} alt="" className="size-full object-cover" />
          : <span className="grid size-full place-items-center text-sm text-ash">No photo sent</span>}
      </Link>
      <div className="min-w-0">
        <h3 className="text-xl break-words"><Link href={`/designer/requests/${b.code}`} className="hover:underline">{b.title}</Link></h3>
        <p className="mt-1">{KIND[b.kind]}. {b.sort}.</p>
        <p className="figures mt-1 text-sm text-ash">{b.budgetCents ? `Budget about ${moneyShort(b.budgetCents)}` : "No budget given"}. {URGENCY[b.urgency]}. Asked {when(b.askedAt)}.</p>
        {b.unread && <p className="mt-2"><Status>New message</Status></p>}
      </div>
      <Link href={`/designer/requests/${b.code}`} className={cx("btn sm:col-start-2 sm:justify-self-start lg:col-start-auto", first ? "btn-go" : "btn-plain")}>Read it and quote</Link>
    </li>
  );
}

function stage(p: DesignJob): { tone: "on" | "wait" | "problem" | "off"; say: string } {
  if (p.status === "refunded") return { tone: "problem", say: "Refunded" };
  if (p.status === "cancelled") return { tone: "problem", say: "Cancelled" };
  if (p.status === "completed") return { tone: "off", say: "Approved" };
  if (p.status === "delivered") return { tone: "wait", say: "Being checked" };
  return p.stage === "changes_requested" ? { tone: "on", say: "Changes asked for" } : { tone: "on", say: "Designing" };
}

function Jobs({ list, due, finished }: { list: DesignJob[]; due?: boolean; finished?: boolean }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  return (
    <table className="data mt-3">
      <thead><tr><th>Project</th><th>Stage</th><th className="hidden sm:table-cell">{finished ? "Finished" : due ? "Send files by" : "Sent"}</th><th className="text-right!">You earn</th></tr></thead>
      <tbody>
        {list.map((p) => {
          const s = stage(p), late = due && p.dueOn && p.dueOn < today;
          return (
            <tr key={p.code}>
              <td><Link href={`/designer/projects/${p.code}`} className="link font-bold">{p.title}</Link><span className="figures block text-ash">{p.code}, {p.customer}</span>{p.unread && <span className="mt-1 block"><Status>New message</Status></span>}</td>
              <td><Status tone={s.tone}>{s.say}</Status>{due && p.dueOn && <span className={cx("figures mt-1 block sm:hidden", late && "font-bold text-stop")}>by {day(p.dueOn)}</span>}</td>
              <td className={cx("figures hidden sm:table-cell", late && "font-bold text-stop")}>{due ? (p.dueOn ? `${day(p.dueOn)}${late ? ", late" : ""}` : "To agree") : when(finished && p.completedAt ? p.completedAt : p.updatedAt)}</td>
              <td className="figures text-right font-bold">{money(p.earningsCents)}{finished && p.paid && <span className="block font-normal text-ash">{p.paid === "paid" ? "Paid to you" : p.paid === "reversed" ? "Nothing due" : "Waiting"}</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
