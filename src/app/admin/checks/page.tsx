import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { decidePrinter, decideProvider } from "@/app/actions/staff";
import { cx } from "@/lib/cx";
import { count, date, money, size } from "@/lib/format";
import { providersToCheck, type PrinterToCheck } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { studentOf } from "@/server/people/students";
import { DemoTag, Notice, Prose, Specs, Status } from "@/ui/bits";
import { AVAILABLE, plain, WEEK } from "@/ui/words";
import { Act } from "../act";
import { Actions, None, Title } from "../parts";

export const metadata: Metadata = { title: "New makers and designers" };
export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Checks /></Suspense>;
}

const BACK = { kind: "note", name: "note", label: "What needs to change?", hint: "They see these words, so say what to fix and how." } as const;

/** Somebody we suspended may be trying again under a new account. */
const Before = ({ names, what }: { names: string[]; what: "workshop" | "page" }) => names.length > 0 && (
  <Notice className="mt-4" title="We suspended somebody like this before">{names.join(", ")} had the same {what === "workshop" ? "ABN or " : ""}name. <Link href={`/admin/people?q=${encodeURIComponent(names[0])}`} className="link">Read why</Link> before you approve this {what}.</Notice>
);

async function Checks() {
  await requireStaff();
  const { makers, printers, designers } = await providersToCheck();
  return (
    <>
      <Title>New makers and designers</Title>
      <section id="makers" aria-labelledby="h-makers" className="scroll-mt-6">
        <h2 id="h-makers" className="mb-3 text-xl">Makers</h2>
        {!makers.length && <None>No new makers are waiting.</None>}
        <ul className={cx(makers.length > 0 && "border-t-2 border-ink")}>
          {makers.map(({ m, person, email, confirmed, payouts, before, rates, printers: owned }, i) => (
            <li key={m.id} className="grid gap-x-12 gap-y-6 border-b-2 border-ink py-7 lg:grid-cols-[1fr_22rem]">
              <div>
                <h3 className="flex flex-wrap items-center gap-x-3 text-lg">{m.displayName}{m.isDemo && <DemoTag />}</h3>
                <p className="text-sm text-ash"><Link href={`/admin/people/${m.userId}`} className="link">{person}</Link>, {email}{!confirmed && ", not confirmed"}</p>
                <Before names={before} what="workshop" />
                <Prose text={m.bio || "Nothing written about themselves."} className="mt-3 max-w-2xl" />
                <h4 className="mt-6 text-base">{count(owned.length, "printer")}</h4>
                <ul className="mt-2 border-t border-line">{owned.map((p) => <Printer key={p.id} p={p} />)}</ul>
                <Actions>
                  <Act action={decideProvider} send={{ kind: "maker", id: m.id, decision: "approve" }} label="Approve this maker" busy="Approving" look={i ? "plain" : "go"} />
                  <Act action={decideProvider} send={{ kind: "maker", id: m.id, decision: "return" }} label="Send it back" busy="Sending" fields={[BACK]} />
                </Actions>
                <p className="mt-3 max-w-prose text-sm text-ash">Approving puts their page up. Each printer has to pass by itself before it is offered work.</p>
              </div>
              <Specs rows={[
                ["Private address", `${m.addressLine1}, ${m.suburb} ${m.state} ${m.postcode}`],
                ["Distances from", m.precision === "device" ? "The spot their device gave" : "The middle of the suburb"],
                ["ABN", m.abn ? <a key="abn" className="link" href={`https://abr.business.gov.au/ABN/View?abn=${m.abn}`} rel="noreferrer noopener" target="_blank">{m.abn}</a> : "None given"],
                ["GST registered", m.gstRegistered ? "Yes" : "No"],
                ["Works", WEEK.filter(([d]) => m.workdays.includes(d)).map(([, name]) => name.slice(0, 3)).join(", ") || "No days chosen"],
                ["Prints", `${m.dailyPrintHours} hours a day, ${count(m.maxOpenJobs, "job")} at once`],
                ["Posts within", count(m.handlingDays, "working day")],
                ["Postage prices", m.offersShipping ? rates.map((r) => `${r.label} ${money(r.priceCents)}`).join(", ") || "None set" : "Does not post"],
                ["Collection", m.offersCollection ? "Yes" : "No"],
                ["Payout details", payouts ? "Ready" : "Not finished"],
                ["Sent in", date(m.updatedAt)],
              ]} />
            </li>
          ))}
        </ul>
      </section>

      <section id="printers" aria-labelledby="h-printers" className="mt-14 scroll-mt-6">
        <h2 id="h-printers" className="mb-3 text-xl">Printers added by makers who are already live</h2>
        {!printers.length && <None>Nothing new to check.</None>}
        {printers.map((m) => (
          <div key={m.id} className="mb-8"><h3 className="flex flex-wrap items-center gap-x-3 text-base">{m.name}, {m.suburb} {m.state}{m.isDemo && <DemoTag />}</h3><ul className="mt-2 border-t border-line">{m.printers.map((p) => <Printer key={p.id} p={p} />)}</ul></div>
        ))}
      </section>

      <section id="designers" aria-labelledby="h-designers" className="mt-14 scroll-mt-6">
        <h2 id="h-designers" className="mb-3 text-xl">Designers</h2>
        {!designers.length && <None>No new designers are waiting.</None>}
        <ul className={cx(designers.length > 0 && "border-t-2 border-ink")}>
          {designers.map(({ d, person, email, confirmed, payouts, before, specs, services, work }, i) => (
            <li key={d.id} className="grid gap-x-12 gap-y-6 border-b-2 border-ink py-7 lg:grid-cols-[1fr_22rem]">
              <div>
                <h3 className="flex flex-wrap items-center gap-x-3 text-lg">{d.displayName}{d.isDemo && <DemoTag />}</h3>
                <p className="text-sm text-ash"><Link href={`/admin/people/${d.userId}`} className="link">{person}</Link>, {email}{!confirmed && ", not confirmed"}</p>
                <Before names={before} what="page" />
                <p className="mt-3 font-bold">{d.headline}</p>
                <Prose text={d.bio || "Nothing written about themselves."} className="mt-2 max-w-2xl" />
                <h4 className="mt-6 text-base">Work they have shown</h4>
                <ul className="mt-3 flex flex-wrap gap-4">
                  {work.map((w) => (
                    <li key={w.id} className="w-40 text-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element -- not public until this person is approved */}
                      {(w.imagePath || w.imageFileId) ? <img src={w.imagePath ?? `/api/files/${w.imageFileId}`} alt="" className="aspect-square w-full rounded-picture bg-bed object-cover" /> : <span className="grid aspect-square place-items-center rounded-picture bg-desk text-ash">No picture</span>}
                      <b className="mt-1.5 block leading-tight">{w.title}</b>
                      {w.externalUrl && <a href={w.externalUrl} target="_blank" rel="noreferrer noopener nofollow" className="link break-all">{URL.parse(w.externalUrl)?.hostname ?? w.externalUrl}</a>}
                    </li>
                  ))}
                </ul>
                <h4 className="mt-6 text-base">Services</h4>
                <ul className="mt-2 border-t border-line text-sm">{services.map((s) => <li key={s.id} className="flex justify-between gap-6 border-b border-line py-2.5"><span><b>{s.title}</b><span className="block text-ash">{s.description}</span></span><span className="figures whitespace-nowrap">{money(s.priceCents)}{s.pricing === "hourly" && " an hour"}</span></li>)}</ul>
                <Actions>
                  <Act action={decideProvider} send={{ kind: "designer", id: d.id, decision: "approve" }} label="Approve this designer" busy="Approving" look={i || makers.length ? "plain" : "go"} />
                  <Act action={decideProvider} send={{ kind: "designer", id: d.id, decision: "return" }} label="Send it back" busy="Sending" fields={[BACK]} />
                </Actions>
              </div>
              <Specs rows={[
                ["Studying", d.schoolEmail ? `${d.course}, ${d.school}` : "No"], ...(d.schoolEmail ? [["School email", `${d.schoolEmail}, ${studentOf(d) ? "confirmed" : "not confirmed"}`] as [string, string]] : []),
                ["Company", d.company ?? "None"], ["Where", `${d.suburb ?? ""} ${d.state ?? ""}`.trim() || "Not given"], ["Does", specs.join(", ")], ["Software", d.software.join(", ") || "Not given"], ["Experience", d.yearsExperience ? count(d.yearsExperience, "year") : "Not given"],
                ["Hourly rate", d.hourlyRateCents ? money(d.hourlyRateCents) : "Not given"], ["Smallest project", d.minimumProjectCents ? money(d.minimumProjectCents) : "Not given"], ["Available", AVAILABLE[d.availability]],
                ["Links", d.links.length ? d.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer noopener nofollow" className="link block">{l.label}</a>) : "None"], ["Payout details", payouts ? "Ready" : "Not finished"], ["Sent in", date(d.updatedAt)],
              ]} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Printer({ p }: { p: PrinterToCheck }) {
  const m = p.model;
  return (
    <li className="border-b border-line py-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <b className="text-base">{m.manufacturer} {m.model}</b>
        <span className="text-ash">{p.nickname}</span>
      </div>
      <p className="mt-1">{size(m.usableX, m.usableY, m.usableZ)}, {p.nozzleMm} mm nozzle. {money(p.hourlyRateCents)} an hour, {money(p.setupFeeCents)} to set up{p.minimumJobCents > 0 && `, ${money(p.minimumJobCents)} minimum`}.</p>
      <p className="mt-1">{p.materials.map((x) => `${plain(x.name)} at ${money(x.pricePerKgCents)} a kg`).join(", ") || "No materials listed"}</p>
      {p.changes.length ? <ul className="mt-2 border-l-[6px] border-ink bg-desk py-2 pl-3">{p.changes.map((c) => <li key={c}>{c}</li>)}</ul> : <p className="mt-1 text-ash">Same as the manufacturer sells it.</p>}
      {p.unusual.length > 0 && <p className="mt-2 font-bold text-stop">The manufacturer does not list {p.unusual.map(plain).join(", ")} for this printer.</p>}
      {p.limitations && <p className="mt-2">They say: {p.limitations}</p>}
      {p.verification === "pending" ? (
        <Actions>
          <Act action={decidePrinter} send={{ id: p.id, decision: "approve" }} label="Pass this printer" busy="Passing" />
          <Act action={decidePrinter} send={{ id: p.id, decision: "return" }} label="Turn it down" busy="Sending" look="quiet" fields={[BACK]} />
        </Actions>
      ) : <p className="mt-2"><Status tone={p.verification === "verified" ? "on" : "problem"}>{p.verification === "verified" ? "Passed" : p.verification === "rejected" ? "Turned down" : "Not sent in"}</Status></p>}
    </li>
  );
}
