import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { changeRole, suspend } from "@/app/actions/staff";
import { count, date, money, size, when } from "@/lib/format";
import { staffPerson } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { studentOf } from "@/server/people/students";
import { DemoTag, Rating, Specs, Status } from "@/ui/bits";
import { Act } from "../../act";
import { Actions, did, OrderStatusTag, ProviderStatus, Table } from "../../parts";

export const metadata: Metadata = { title: "Person" };
export default function Page(p: PageProps<"/admin/people/[id]">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Person {...p} /></Suspense>;
}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type Jobs = NonNullable<Awaited<ReturnType<typeof staffPerson>>>["bought"];

async function Person({ params }: PageProps<"/admin/people/[id]">) {
  const { user } = await requireStaff(), { id } = await params, v = UUID.test(id) ? await staffPerson(id) : null;
  if (!v) notFound();
  const { user: u, maker, designer, account } = v, boss = user.role === "admin", n = (...s: string[]) => v.record.filter((r) => s.includes(r.status)).reduce((t, r) => t + r.n, 0);
  return (
    <>
      <header className="mt-10 border-b-2 border-ink pb-5">
        <p className="text-sm"><Link href="/admin/people" className="link">Everyone</Link></p>
        <h1 className="mt-2 flex flex-wrap items-center gap-3 text-2xl">{u.name}{u.isDemo && <DemoTag />}</h1>
        <p className="mt-1 break-all">{u.email}{!u.confirmed && ", not confirmed"}</p>
        <p className="text-sm text-ash">Joined {date(u.at)}. {u.role === "admin" ? "Administrator." : u.role === "support" ? "Support." : ""}</p>
      </header>
      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-12">
          {maker && (
            <section aria-labelledby="h-maker">
              <h2 id="h-maker" className="flex flex-wrap items-center gap-3 text-xl">{maker.status === "active" ? <Link href={`/printers/${maker.slug}`} className="link">{maker.displayName}</Link> : maker.displayName}<ProviderStatus status={maker.status} paused={!!maker.pausedAt} /></h2>
              <p className="mt-1 text-sm text-ash">Prints for people</p>
              <Specs className="mt-4" rows={[
                ["Private address", `${maker.addressLine1}, ${maker.suburb} ${maker.state} ${maker.postcode}`], ["Rating", <Rating key="r" sum={maker.ratingSum} count={maker.ratingCount} />],
                ["Jobs offered", String(v.record.reduce((t, r) => t + r.n, 0))], ["Took and finished", String(n("fulfilled"))], ["Took, still going", String(n("accepted"))], ["Said no", String(n("declined"))], ["Did not answer", String(n("expired"))], ["Pulled out after saying yes", String(n("cancelled_by_maker"))],
              ]} />
              <ul className="mt-6 border-t-2 border-ink text-sm">{v.printers.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2.5"><span><b>{p.model.manufacturer} {p.model.model}</b><span className="block text-ash">{p.nickname}, {size(p.model.usableX, p.model.usableY, p.model.usableZ)}</span></span><Status tone={p.verification === "rejected" ? "problem" : p.status === "active" && p.verification === "verified" ? "on" : "wait"}>{p.status === "retired" ? "Removed" : p.verification === "pending" ? "To check" : p.verification === "rejected" ? "Turned down" : p.verification === "unverified" ? "Not sent in" : p.status === "paused" ? "Paused" : "Taking work"}</Status></li>)}</ul>
              <Suspension kind="maker" id={maker.id} name={maker.displayName} status={maker.status} boss={boss} />
              <Work title="Jobs they printed" rows={v.made} />
            </section>
          )}
          {designer && (
            <section aria-labelledby="h-designer">
              <h2 id="h-designer" className="flex flex-wrap items-center gap-3 text-xl">{designer.status === "active" && !designer.pausedAt ? <Link href={`/designers/${designer.slug}`} className="link">{designer.displayName}</Link> : designer.displayName}<ProviderStatus status={designer.status} paused={!!designer.pausedAt} /></h2>
              <p className="mt-1 text-sm text-ash">Designs for people</p>
              <Specs className="mt-4" rows={[["Where", `${designer.suburb ?? ""} ${designer.state ?? ""}`.trim() || "Not given"], ["Studying", designer.schoolEmail ? `${designer.course}, ${designer.school}` : "No"],
                ...(designer.schoolEmail ? [["School email", `${designer.schoolEmail}, ${studentOf(designer) ? `confirmed ${date(designer.schoolConfirmedAt!)}` : "not confirmed"}`] as [string, string]] : []), ["Rating", <Rating key="r" sum={designer.ratingSum} count={designer.ratingCount} />], ["Projects", String(v.designed.length)]]} />
              <Suspension kind="designer" id={designer.id} name={designer.displayName} status={designer.status} boss={boss} />
              <Work title="Projects they took on" rows={v.designed} />
            </section>
          )}
          <section aria-labelledby="h-bought"><h2 id="h-bought" className="text-xl">Orders they placed</h2>{v.bought.length ? <Work rows={v.bought} /> : <p className="mt-2 text-ash">None yet.</p>}</section>
        </div>
        <aside className="grid grid-cols-[minmax(0,1fr)] content-start gap-10">
          {(maker || designer) && (
            <section aria-labelledby="h-payouts"><h2 id="h-payouts" className="mb-2 text-lg">Getting paid</h2>
              {account ? <Specs rows={[["Set up with", account.provider === "stripe" ? "Stripe" : "Test payments"], ["Can receive money", account.transfersActive ? "Yes" : "Not yet"], ["Can send it to a bank", account.payoutsActive ? "Yes" : "Not yet"], ["Still to give Stripe", account.requirementsDue.length ? count(account.requirementsDue.length, "detail") : "Nothing"]]} /> : <p className="text-sm">They have not started payout setup. Anything they earn waits until they do.</p>}
            </section>
          )}
          {v.listed > 0 && <p><Link className="link" href={`/admin/designs?show=published&q=${encodeURIComponent(u.name)}`}>{count(v.listed, "design")} sent in</Link></p>}
          {boss && (
            <section aria-labelledby="h-role"><h2 id="h-role" className="mb-2 text-lg">What they can do here</h2>
              <p className="text-sm">{u.role === "member" ? "An ordinary account. They see their own things only." : u.role === "support" ? "Support. They can check people and designs, and move jobs. They cannot send money or change roles." : "Administrator. They can do everything."}</p>
              {u.id === user.id ? <p className="mt-2 text-sm text-ash">You cannot change your own role.</p> : <Actions><Act action={changeRole} send={{ id: u.id }} label="Change role" busy="Saving" fields={[{ kind: "pick", name: "role", label: "Role", value: u.role, options: [{ value: "member", label: "Ordinary account" }, { value: "support", label: "Support" }, { value: "admin", label: "Administrator" }] }]} yes="Save role" /></Actions>}
            </section>
          )}
          {v.log.length > 0 && <section aria-labelledby="h-log"><h2 id="h-log" className="mb-2 text-lg">What was changed</h2><ul className="border-t border-line text-sm">{v.log.map((l) => <li key={l.id} className="border-b border-line py-2.5">{did(l.action)}{l.action === "user.email" ? <span className="block break-all text-ash">It was {l.target}</span> : l.detail && <span className="block text-ash">{l.detail}</span>}<span className="block text-ash">{l.by ?? "Someone"}, {when(l.at)}</span></li>)}</ul></section>}
        </aside>
      </div>
    </>
  );
}

function Suspension({ kind, id, name, status, boss }: { kind: "maker" | "designer"; id: string; name: string; status: string; boss: boolean }) {
  if (status !== "active" && status !== "suspended") return null;
  if (!boss) return <p className="mt-4 text-sm text-ash">Suspending someone needs an administrator.</p>;
  return (
    <Actions>
      {status === "active"
        ? <Act action={suspend} send={{ kind, id, suspended: "1" }} label={`Suspend ${name}`} busy="Suspending" danger look="quiet" fields={[{ kind: "note", name: "note", label: "Why?", hint: "They see this. Their page comes down and they get no new work. Jobs they already have stay with them until you move them." }]} yes="Suspend them" />
        : <Act action={suspend} send={{ kind, id, suspended: "0" }} label={`Let ${name} back`} busy="Saving" fields={[{ kind: "note", name: "note", label: "Why?", hint: "They see this. Their details go back on the list to check, and they are live once you approve them." }]} yes="Let them back" />}
    </Actions>
  );
}

function Work({ title, rows }: { title?: string; rows: Jobs }) {
  if (!rows.length) return null;
  return (
    <div className="mt-6">
      {title && <h3 className="mb-2 text-base">{title}</h3>}
      <Table label={title ?? "Orders"}>
        <tbody>{rows.map((o) => <tr key={o.code}><td><Link href={`/admin/orders/${o.code}`} className="link font-bold">{o.title}</Link><span className="figures block text-ash">{o.code}{o.placedAt && `, ${date(o.placedAt)}`}</span></td><td><OrderStatusTag status={o.status} /></td><td className="figures text-right">{money(o.totalCents)}</td></tr>)}</tbody>
      </Table>
    </div>
  );
}
