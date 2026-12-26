import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { count, dayMonth, money, size, when } from "@/lib/format";
import { requireUser } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { makerForUser } from "@/server/orders/core";
import { handQuotes } from "@/server/orders/maker-view";
import { Empty, Notice, Specs, Status } from "@/ui/bits";
import { Viewer } from "@/ui/viewer";
import { DETAIL, STRENGTH } from "@/ui/words";
import { Seen } from "@/ui/seen";
import { AnswerQuote } from "./answer";

export const metadata: Metadata = { title: "Parts to price" };

export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Quotes /></Suspense>;
}

type Past = Awaited<ReturnType<typeof handQuotes>>["past"][number];
type Result = "Passed" | "You got it" | "Went elsewhere" | "Ran out" | "On hold" | "Waiting for them";
const TONE: Partial<Record<Result, "on" | "off">> = { Passed: "off", "You got it": "on", "Went elsewhere": "off", "Ran out": "off" };

/** What became of a price. Nobody can take one from a maker who is away, so it waits until they are back. */
function resultOf(r: Past, away: boolean): Result {
  if (r.declinedAt) return "Passed";
  if (r.status === "ordered") return r.chosen ? "You got it" : "Went elsewhere";
  if (r.ranOut) return "Ran out";
  if (r.status === "priced" && !r.chosen) return "Went elsewhere";
  return away ? "On hold" : "Waiting for them";
}

async function Quotes() {
  const m = await makerForUser(db, (await requireUser("/maker/quotes")).userId);
  if (!m) redirect("/sell");
  const { open, past } = await handQuotes(m), away = !!m.pausedAt || m.status !== "active";
  return (
    <>
      <Seen path="/maker/quotes" />
      <h1 className="pt-9 text-2xl">Parts to price</h1>
      <p className="mt-2 max-w-prose text-ash">Now and then the slicer cannot price a file by itself, so we ask a few makers nearby. The customer picks one price, and it becomes an order.</p>
      {m.pausedAt && (open.length > 0 || past.some((r) => resultOf(r, away) === "On hold")) && <Notice className="mt-6 max-w-2xl" title="You are paused">{open.length ? "A customer could not order from you, so take work again before you send a price." : "Customers cannot use the prices you gave until you take work again."}</Notice>}
      {open.length === 0 && <div className="mt-8"><Empty title="Nothing to price">If a part needs your eye, it shows up here and we let you know.</Empty></div>}
      <ul className="mt-8 grid gap-10">
        {open.map((r, i) => (
          <li key={r.id} className="grid gap-x-10 gap-y-6 border-t-2 border-ink pt-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
            {r.meshId && r.size ? <Viewer className="aspect-[4/3] self-start rounded-picture lg:aspect-square" meshId={r.meshId} size={r.size} label={`3D view of ${r.title}`} /> : <div className="grid aspect-[4/3] place-items-center rounded-picture bg-road px-8 text-center text-sm text-ash">We could not draw this file. Download it to take a look.</div>}
            <div>
              <h2 className="text-xl break-words">{r.title}</h2>
              <p className="mt-1 text-sm text-ash">Asked {when(r.at)}. After {count(POLICY.askHours, "hour")} we ask somebody else as well, but you can answer until {dayMonth(r.until)}. <a className="link" href={`/api/files/${r.fileId}`} download>Download {r.filename}</a></p>
              {r.problem && <Notice className="mt-4">{r.problem}</Notice>}
              {r.said && <p className="mt-4"><b>They said:</b> {r.said}</p>}
              <Specs className="mt-3 max-w-xl" rows={[["Make", `${r.quantity} × ${r.material}${r.colour ? `, ${r.colour.toLowerCase()}` : ""}`], ...(r.size ? [["Size", size(...r.size)] as [string, ReactNode]] : []), ["Detail and strength", `${DETAIL[r.quality]}, ${STRENGTH[r.strength].toLowerCase()}`], ["Your printer", r.printer], ["Getting it there", r.delivery === "collect" ? "They will collect it" : r.suburb ? `Post to ${r.suburb}, ${r.state}` : "Post"]]} />
              <div className="mt-6"><AnswerQuote id={r.id} collect={r.delivery === "collect"} first={i === 0} who={r.suburb ?? "them"} /></div>
            </div>
          </li>
        ))}
      </ul>
      {past.length > 0 && (
        <section className="mt-14" aria-labelledby="past"><h2 id="past" className="text-xl">Prices you have given</h2>
          <table className="data mt-3"><caption className="sr-only">{count(past.length, "part")}</caption><thead><tr><th>Part</th><th>Your price</th><th className="hidden sm:table-cell">Days</th><th>Result</th></tr></thead>
            <tbody>{past.map((r) => <tr key={r.id}><td>{r.title}<span className="block text-ash">{when(r.answeredAt ?? r.declinedAt ?? r.at)}</span></td><td className="figures">{r.itemsCents ? `${money(r.itemsCents)}${r.shippingCents ? ` + ${money(r.shippingCents)} post` : ""}` : "Passed"}</td><td className="figures hidden sm:table-cell">{r.productionDays ?? ""}</td><td><Status tone={TONE[resultOf(r, away)]}>{resultOf(r, away)}</Status></td></tr>)}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
