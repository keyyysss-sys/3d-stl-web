import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { count, money, size, when } from "@/lib/format";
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

async function Quotes() {
  const m = await makerForUser(db, (await requireUser("/maker/quotes")).userId);
  if (!m) redirect("/sell");
  const { open, past } = await handQuotes(m);
  return (
    <>
      <Seen path="/maker/quotes" />
      <h1 className="pt-9 text-2xl">Parts to price</h1>
      <p className="mt-2 max-w-prose text-ash">Now and then the slicer cannot price a file by itself, so we ask up to three makers nearby. The customer picks one price, and it becomes an order.</p>
      {open.length === 0 && <div className="mt-8"><Empty title="Nothing to price">If a part needs your eye, it shows up here and we let you know.</Empty></div>}
      <ul className="mt-8 grid gap-10">
        {open.map((r, i) => (
          <li key={r.id} className="grid gap-x-10 gap-y-6 border-t-2 border-ink pt-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
            {r.meshId && r.size ? <Viewer className="aspect-[4/3] self-start rounded-picture lg:aspect-square" meshId={r.meshId} size={r.size} label={`3D view of ${r.title}`} /> : <div className="grid aspect-[4/3] place-items-center rounded-picture bg-road px-8 text-center text-sm text-ash">We could not draw this file. Download it to take a look.</div>}
            <div>
              <h2 className="text-xl break-words">{r.title}</h2>
              <p className="mt-1 text-sm text-ash">Asked {when(r.at)}. <a className="link" href={`/api/files/${r.fileId}`} download>Download {r.filename}</a></p>
              {r.problem && <Notice className="mt-4">{r.problem}</Notice>}
              {r.note && <p className="mt-4"><b>They said:</b> {r.note}</p>}
              <Specs className="mt-3 max-w-xl" rows={[["Make", `${r.quantity} × ${r.material}${r.colour ? `, ${r.colour.toLowerCase()}` : ""}`], ...(r.size ? [["Size", size(...r.size)] as [string, ReactNode]] : []), ["Detail and strength", `${DETAIL[r.quality]}, ${STRENGTH[r.strength].toLowerCase()}`], ["Your printer", r.printer], ["Getting it there", r.delivery === "collect" ? "They will collect it" : r.suburb ? `Post to ${r.suburb}, ${r.state}` : "Post"]]} />
              <div className="mt-6"><AnswerQuote id={r.id} collect={r.delivery === "collect"} first={i === 0} who={r.suburb ?? "them"} /></div>
            </div>
          </li>
        ))}
      </ul>
      {past.length > 0 && (
        <section className="mt-14" aria-labelledby="past"><h2 id="past" className="text-xl">Prices you have given</h2>
          <table className="data mt-3"><caption className="sr-only">{count(past.length, "part")}</caption><thead><tr><th>Part</th><th>Your price</th><th className="hidden sm:table-cell">Days</th><th>Result</th></tr></thead>
            <tbody>{past.map((r) => <tr key={r.id}><td>{r.title}<span className="block text-ash">{when(r.answeredAt ?? r.declinedAt ?? r.at)}</span></td><td className="figures">{r.itemsCents ? `${money(r.itemsCents)}${r.shippingCents ? ` + ${money(r.shippingCents)} post` : ""}` : "Passed"}</td><td className="figures hidden sm:table-cell">{r.productionDays ?? ""}</td><td>{r.declinedAt ? <Status tone="off">Passed</Status> : r.status === "ordered" && r.chosen ? <Status tone="on">You got it</Status> : ["priced", "ordered"].includes(r.status) && !r.chosen ? <Status tone="off">Went elsewhere</Status> : <Status>Waiting for them</Status>}</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
