import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { count, day, duration, km, money, when } from "@/lib/format";
import { requireUser } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { makerForUser } from "@/server/orders/core";
import { makerJobs, setupOf, type MakerJob } from "@/server/orders/maker-view";
import { add, titles } from "@/server/orders/parcel";
import { STATUS_LABEL } from "@/server/orders/state";
import { Notice, Status } from "@/ui/bits";
import { KeepFresh } from "@/ui/keep-fresh";
import { one } from "@/ui/searched";
import { plain } from "@/ui/words";

export default function Page(p: PageProps<"/maker">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Jobs {...p} /></Suspense>;
}

async function Jobs({ searchParams }: PageProps<"/maker">) {
  const q = await searchParams, { userId } = await requireUser("/maker");
  const m = await makerForUser(db, userId);
  if (!m) redirect("/sell");
  const [{ offers, toMake, out, done }, setup] = await Promise.all([makerJobs(m), setupOf(m, userId)]);
  const hours = toMake.reduce((n, j) => n + (j.printSeconds ?? 0) * j.quantity, 0);
  return (
    <>
      <KeepFresh seconds={30} />
      <h1 className="sr-only">Jobs</h1>
      <div className="mt-8 grid gap-3">
        {one(q.declined) && <Notice>That job has gone to the next maker. Nothing else for you to do.</Notice>}
        {m.status === "draft" && <Notice title="You are not live yet">Finish your set-up and send it to us for checking. <Link href="/sell/start" className="link font-bold">Carry on setting up</Link></Notice>}
        {m.status === "pending_review" && <Notice title="We are checking your details">We look at every new maker and printer by hand. Your first jobs will show up here once you are live.</Notice>}
        {m.status === "suspended" && <Notice tone="problem" title="Your workshop is suspended">You will not get new jobs. Check your email for the reason, or reply to it to talk to us.</Notice>}
        {m.status !== "draft" && !setup.payouts && <Notice title="Add your bank details">You can take jobs now, but we cannot pay you until this is done. <Link href="/maker/payouts" className="link font-bold">Set up payouts</Link></Notice>}
      </div>

      {offers.length > 0 && (
        <section className="mt-8" aria-labelledby="offers">
          <h2 id="offers" className="text-2xl">{offers.length === 1 ? "A job needs your answer" : `${offers.length} jobs need your answer`}</h2>
          <ul className="mt-5 grid gap-4">{offers.map((jobs, i) => <Offer key={jobs[0].code} jobs={jobs} first={i === 0} />)}</ul>
        </section>
      )}

      <section className="mt-12" aria-labelledby="make">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8"><h2 id="make" className="text-xl">To make</h2>{hours > 0 && <p className="figures text-sm text-ash">About {duration(hours)} of printing ahead</p>}</div>
        {toMake.length ? <Table jobs={toMake} due /> : <Nothing>{offers.length ? "Accept a job and it moves here." : m.status === "active" && !m.pausedAt ? "Nothing in your queue. When someone nearby needs a part your printers can make, it appears here and we let you know." : "Nothing in your queue."}</Nothing>}
      </section>
      {out.length > 0 && <section className="mt-12" aria-labelledby="out"><h2 id="out" className="text-xl">With the customer</h2><Table jobs={out} /></section>}
      {done.length > 0 && <section className="mt-12" aria-labelledby="done"><h2 id="done" className="text-xl">Finished</h2><Table jobs={done} finished /></section>}
    </>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="mt-3 max-w-prose border-t-2 border-ink pt-4 text-ash">{children}</p>;
const what = (j: MakerJob) => `${j.quantity} × ${plain(j.material)}${j.colour ? `, ${j.colour.toLowerCase()}` : ""}`;

/** One question for everything that goes in one parcel. */
function Offer({ jobs, first }: { jobs: MakerJob[]; first: boolean }) {
  const [j] = jobs, several = jobs.length > 1, pictures = jobs.filter((x) => x.image).slice(0, 4);
  return (
    <li className="sign sign-flush grid items-center gap-x-7 gap-y-4 p-4 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:p-5 lg:grid-cols-[7.5rem_minmax(0,1fr)_auto_auto]">
      <div className={cx("hidden aspect-square gap-1 overflow-hidden rounded-picture bg-road sm:grid", pictures.length > 1 && "grid-cols-2 bg-paper")}>{pictures.map((x) => <div key={x.code} className="relative" style={{ background: x.tint ?? undefined }}><Image src={x.image!} alt="" fill sizes="8rem" className="object-cover" /></div>)}</div>
      <div className="min-w-0">
        <h3 className="text-xl break-words"><Link href={`/maker/jobs/${j.code}`} className="hover:underline">{titles(jobs)}</Link></h3>
        {jobs.map((x) => <p key={x.code} className="mt-1">{several && <><b>{x.title}:</b> </>}{what(x)}, on {x.printer}{x.printSeconds ? <>, <span className="figures">{duration(x.printSeconds * x.quantity)}</span> to print</> : null}</p>)}
        <p className="mt-1 text-sm text-ash">{j.delivery === "ship" ? `Post to ${j.going}${several ? " in one parcel" : ""}` : `${j.customer} will collect it from you`}{j.delivery === "collect" && j.distanceKm !== null && ` (lives ${km(j.distanceKm).toLowerCase()} away)`}. Answer by <b className="text-ink">{when(j.respondBy)}</b> or {several ? "they go" : "it goes"} to someone else.</p>
      </div>
      <p className="figures sm:col-start-2 lg:col-start-auto lg:text-right"><span className="block text-sm text-ash">You earn</span><span className="text-2xl font-extrabold tracking-tight">{money(add(jobs, (x) => x.earningsCents))}</span></p>
      <Link href={`/maker/jobs/${j.code}`} className={cx("btn sm:col-start-2 sm:justify-self-start lg:col-start-auto", first ? "btn-go" : "btn-plain")}>See the job</Link>
    </li>
  );
}

function Table({ jobs, due, finished }: { jobs: MakerJob[]; due?: boolean; finished?: boolean }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  const mates = (j: MakerJob) => jobs.filter((x) => j.parcelId && x.parcelId === j.parcelId && x.id !== j.id);
  return (
    <table className="data mt-3">
      <thead><tr><th>Job</th><th className="hidden sm:table-cell">Make</th><th>{finished ? "Result" : "Stage"}</th><th className="hidden md:table-cell">{due ? "Post or have ready by" : finished ? "Finished" : "Going to"}</th><th className="text-right!">You earn</th></tr></thead>
      <tbody>
        {jobs.map((j) => {
          const late = due && j.dispatchBy && j.dispatchBy < today;
          return (
            <tr key={j.code}>
              <td><Link href={`/maker/jobs/${j.code}`} className="link font-bold">{j.title}</Link><span className="figures block text-ash">{j.code}, {j.customer}</span>{mates(j).length > 0 && !finished && <span className="block text-ash">Same parcel as {titles(mates(j))}</span>}{j.unread && <span className="mt-1 block"><Status>New message</Status></span>}</td>
              <td className="hidden sm:table-cell">{what(j)}<span className="block text-ash">{j.printer}{j.printSeconds ? `, ${duration(j.printSeconds * j.quantity)}` : ""}</span></td>
              <td><Status tone={j.status === "printing" ? "on" : ["refunded", "cancelled"].includes(j.status) ? "problem" : finished ? "off" : "wait"}>{j.status === "accepted" ? "Ready to start" : STATUS_LABEL[j.status]}</Status>{due && j.dispatchBy && <span className={cx("figures mt-1 block md:hidden", late && "font-bold text-stop")}>by {day(j.dispatchBy)}</span>}</td>
              <td className={cx("figures hidden md:table-cell", late && "font-bold text-stop")}>{due ? (j.dispatchBy ? `${day(j.dispatchBy)}${late ? ", late" : ""}` : "To agree") : finished ? (j.completedAt ? when(j.completedAt) : when(j.updatedAt)) : (j.going ?? "Collection")}</td>
              <td className="figures text-right font-bold">{money(j.earningsCents)}{finished && j.paid && <span className="block font-normal text-ash">{j.paid === "paid" ? "Paid to you" : j.paid === "reversed" ? "Taken back" : "Waiting"}</span>}</td>
            </tr>
          );
        })}
      </tbody>
      <caption className="sr-only">{count(jobs.length, "job")}</caption>
    </table>
  );
}
