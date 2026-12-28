import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { retryJob, sendEmailNow } from "@/app/actions/staff";
import { count, when } from "@/lib/format";
import { badHooks, deadJobs, findEmails, MAIL_VIEWS, readEmail, slicerInUse, staffLog } from "@/server/admin/desk";
import { jobHealth } from "@/server/admin/queries";
import { requireStaff } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { workerKeepsUp } from "@/server/jobs/queue";
import { Notice, Status, type Tone } from "@/ui/bits";
import { one } from "@/ui/searched";
import { Act } from "../act";
import { Actions, did, Find, None, pageOf, Pages, Table, Title, viewOf, Views } from "../parts";

export const metadata: Metadata = { title: "Email and system" };
export default function Page(p: PageProps<"/admin/system">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><System {...p} /></Suspense>;
}

const MAIL: Record<string, [Tone, string]> = { queued: ["wait", "Waiting to go"], sending: ["wait", "Going now"], sent: ["on", "Sent"], delivered: ["on", "Arrived"], bounced: ["problem", "Bounced"], complained: ["problem", "Marked as spam"], failed: ["problem", "Failed"], held: ["off", "Held"] };
const TASK: Record<string, string> = { "design.sync": "Import designs", "model.analyse": "Read a 3D file", "slice.run": "Work out a price", "order.offer": "Offer a job to makers", "order.offer-expired": "Move on when a maker does not answer", "order.auto-complete": "Finish an order", "waitlist.check": "Look for makers for waiting orders", "quote.ask": "Ask makers for a price by hand", "webhook.process": "Read a message from Stripe or Resend", "payment.transfer": "Pay a maker or designer", "payment.refund": "Send a refund", "payment.balance": "Check our Stripe balance", "email.send": "Send an email", "data.tidy": "Delete what is no longer needed", "storage.remove": "Delete a stored file" };

async function System({ searchParams }: PageProps<"/admin/system">) {
  const { user } = await requireStaff();
  const s = await searchParams, view = viewOf(MAIL_VIEWS, one(s.show), "all"), q = one(s.q, 80), page = pageOf(one(s.page)), logPage = pageOf(one(s.log)), openId = one(s.email, 40);
  const [emails, shown, dead, hooks, slicer, health, log, keepsUp] = await Promise.all([findEmails({ view, q, page }), openId && /^[0-9a-f-]{36}$/i.test(openId) ? readEmail(openId) : null, deadJobs(), badHooks(), slicerInUse(), jobHealth(), staffLog(logPage), workerKeepsUp()]);
  const keep = { show: view, ...(q && { q }), ...(page > 1 && { page: String(page) }) };
  return (
    <>
      <Title>Email and system</Title>
      <section id="tasks" aria-labelledby="h-tasks" className="scroll-mt-6">
        {!keepsUp && <Notice tone="problem" className="mb-8" title="The worker has stopped or cannot keep up">Something that should start within seconds has waited more than ten minutes. Emails, payments and offers to makers wait too. See on the server that the worker runs. Once it does, everything catches up by itself.</Notice>}
        <h2 id="h-tasks" className="mb-3 text-xl">Background tasks that gave up</h2>
        {dead.length ? (
          <ul className="border-t-2 border-ink">
            {dead.map((j) => (
              <li key={j.id} className="border-b border-line py-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-6"><b className="text-base">{TASK[j.kind] ?? j.kind}</b><span className="figures text-ash">Tried {count(j.attempts, "time")}{j.at && `, last ${when(j.at)}`}</span></div>
                <p className="mt-1 max-w-prose break-words">{j.error ?? "It did not say why."}</p>
                {user.role === "admin" && <Actions><Act action={retryJob} send={{ id: j.id }} label="Run it again" busy="Starting" /></Actions>}
              </li>
            ))}
          </ul>
        ) : <None>None. Anything that fails is tried again by itself first.</None>}
        <details className="mt-6 text-sm" open={!keepsUp}>
          <summary className="link cursor-pointer font-bold">Everything the worker does</summary>
          <Table label="Task queue" min="min-w-[32rem]"><thead><tr><th>Task</th><th className="text-right!">Waiting</th><th className="text-right!">Running</th><th className="text-right!">Gave up</th><th>Oldest one due</th></tr></thead><tbody>{health.map((h) => <tr key={h.kind}><td>{TASK[h.kind] ?? h.kind}</td><td className="figures text-right">{h.queued}</td><td className="figures text-right">{h.running}</td><td className="figures text-right">{h.dead}</td><td className="figures">{h.oldest ? when(h.oldest) : "None"}</td></tr>)}</tbody></Table>
        </details>
        <p className="mt-4 text-sm">{slicer.map((x) => `Prices come from ${x.slicer} ${x.version}, with ${count(x.profiles, "profile")} for ${count(x.printers, "printer model")}.`).join(" ") || "No slicer profiles are loaded, so every price has to be set by hand."}</p>
      </section>

      {hooks.length > 0 && (
        <section aria-labelledby="h-hooks" className="mt-14">
          <h2 id="h-hooks" className="mb-1 text-xl">Messages from Stripe and Resend we could not use</h2>
          <p className="mb-3 max-w-prose text-sm text-ash">They send a failed message again by themselves, for up to a few days.</p>
          <Table label="Webhook errors" min="min-w-[36rem]"><thead><tr><th>From</th><th>About</th><th>When</th><th>What went wrong</th></tr></thead><tbody>{hooks.map((h) => <tr key={h.id}><td>{h.provider}</td><td>{h.type}</td><td className="figures whitespace-nowrap">{when(h.at)}</td><td>{h.error ?? "It never finished."}</td></tr>)}</tbody></Table>
        </section>
      )}

      <section id="email" aria-labelledby="h-email" className="mt-14 scroll-mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-3"><h2 id="h-email" className="text-xl">Email</h2><Find base="/admin/system" q={q} label="Address, subject or kind" show={view} /></div>
        {!emailLive() && <Notice className="mb-5" title="Email is not connected">Every message below was written and kept, and none was sent. Add a Resend key to start sending.</Notice>}
        {shown && (
          <article className="mb-8 border-2 border-ink p-5 text-sm sm:p-7" aria-labelledby="mail-subject">
            <div className="flex flex-wrap items-baseline justify-between gap-4"><h3 id="mail-subject" className="text-lg">{shown.subject}</h3><Link scroll={false} href={`/admin/system?${new URLSearchParams(keep)}#email`} className="link font-bold">Close</Link></div>
            <p className="mt-1 text-ash">To {shown.to}, written {when(shown.at)}{shown.sentAt && `, sent ${when(shown.sentAt)}`}</p>
            <p className="mt-2 flex flex-wrap items-center gap-3"><Status tone={MAIL[shown.status]?.[0] ?? "wait"}>{MAIL[shown.status]?.[1] ?? shown.status}</Status>{shown.error && <span className="text-stop">{shown.error}</span>}</p>
            {shown.hides && <p className="mt-3 font-bold">Private links are hidden here, because they would let anyone act as this person.</p>}
            <pre className="mt-4 max-h-[28rem] overflow-auto border-t border-line pt-4 font-text text-sm whitespace-pre-wrap" tabIndex={0}>{shown.body}</pre>
            {shown.canSend && emailLive() && <Actions><Act action={sendEmailNow} send={{ id: shown.id }} label="Send it now" busy="Sending" /></Actions>}
          </article>
        )}
        <Views label="Emails to show" base="/admin/system" views={MAIL_VIEWS} at={view} keep={{ q }} />
        {emails.rows.length ? (
          <Table label="Emails" min="min-w-[40rem]">
            <thead><tr><th>Subject</th><th>To</th><th>Status</th><th>Written</th></tr></thead>
            <tbody>{emails.rows.map((e) => <tr key={e.id}><td><Link scroll={false} className="link font-bold" href={`/admin/system?${new URLSearchParams({ ...keep, email: e.id })}#email`}>{e.subject}</Link></td><td className="break-all">{e.to}</td><td><Status tone={MAIL[e.status]?.[0] ?? "wait"}>{MAIL[e.status]?.[1] ?? e.status}</Status>{e.error && <span className="mt-1 block text-ash">{e.error}</span>}</td><td className="figures whitespace-nowrap">{when(e.at)}</td></tr>)}</tbody>
          </Table>
        ) : <None>{q ? "No email matches that." : view === "failed" ? "No email has failed." : "Nothing here."}</None>}
        <Pages page={page} more={emails.more} to={(n) => `/admin/system?${new URLSearchParams({ show: view, ...(q && { q }), page: String(n) })}#email`} />
      </section>

      <section id="log" aria-labelledby="h-log" className="mt-14 scroll-mt-6">
        <h2 id="h-log" className="mb-1 text-xl">What staff have done</h2>
        <p className="mb-3 text-sm text-ash">Nobody can edit or remove these.</p>
        {log.rows.length ? (
          <Table label="Staff log" min="min-w-[36rem]"><thead><tr><th>When</th><th>Who</th><th>What</th><th>About</th></tr></thead><tbody>{log.rows.map((l) => <tr key={l.id}><td className="figures whitespace-nowrap">{when(l.at)}</td><td>{l.by ?? "Someone"}</td><td>{did(l.action)}{l.detail && <span className="block max-w-prose text-ash">{l.detail}</span>}</td><td>{l.target}</td></tr>)}</tbody></Table>
        ) : <None>Nothing yet.</None>}
        <Pages page={logPage} more={log.more} to={(n) => `/admin/system?log=${n}#log`} />
      </section>
    </>
  );
}
