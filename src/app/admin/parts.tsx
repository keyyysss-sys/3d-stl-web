import Link from "@/ui/link";
import type { ReactNode } from "react";
import { decideRefund, payAgain, refund, refundedByHand, resendRefund } from "@/app/actions/staff";
import { cx } from "@/lib/cx";
import { count, money } from "@/lib/format";
import { whole } from "@/lib/typed";
import type { OrderStatus } from "@/server/orders/state";
import { STATUS_LABEL } from "@/server/orders/state";
import { Status, type Tone } from "@/ui/bits";
import { Act, type ActField } from "./act";

/** Links that switch a list between its views. */
export function Views<T extends string>({ base, views, at, keep, label }: { base: string; views: Record<T, string>; at: T; keep?: Record<string, string | null>; label: string }) {
  const kept = Object.entries(keep ?? {}).filter((e): e is [string, string] => !!e[1]);
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {(Object.keys(views) as T[]).map((v) => <li key={v}><Link href={`${base}?${new URLSearchParams([["show", v], ...kept])}`} aria-current={v === at ? "true" : undefined} className={cx("inline-flex min-h-11 items-center", v === at ? "font-extrabold underline decoration-[3px] underline-offset-8" : "hover:underline")}>{views[v]}</Link></li>)}
      </ul>
    </nav>
  );
}

export function Find({ base, q, label, show }: { base: string; q: string | null; label: string; show?: string }) {
  return (
    <form action={base} role="search" className="flex w-full gap-2 sm:w-auto">
      {show && <input type="hidden" name="show" value={show} />}
      <label htmlFor="staff-find" className="sr-only">{label}</label>
      <input id="staff-find" name="q" type="search" defaultValue={q ?? ""} placeholder={label} className="input input-sm min-w-0 sm:w-80" />
      <button className="btn btn-sm btn-plain">Search</button>
    </form>
  );
}

export function Pages({ to, page, more }: { to: (page: number) => string; page: number; more: boolean }) {
  if (page === 1 && !more) return null;
  return (
    <nav aria-label="Pages" className="mt-8 flex items-center justify-between text-sm">
      {page > 1 ? <Link className="link font-bold" href={to(page - 1)}>Newer</Link> : <span />}
      <span className="figures text-ash">Page {page}</span>
      {more ? <Link className="link font-bold" href={to(page + 1)}>Older</Link> : <span />}
    </nav>
  );
}

export const Title = ({ children, aside }: { children: ReactNode; aside?: ReactNode }) => <div className="mt-10 mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-4"><h1 className="text-2xl">{children}</h1>{aside}</div>;
/** Wide tables scroll inside their own box, so the page never does. */
export const Table = ({ label, children, min }: { label: string; children: ReactNode; min?: string }) => <div className="relative overflow-x-auto" tabIndex={0} role="group" aria-label={label}><table className={cx("data", min)}>{children}</table></div>;
export const None = ({ children }: { children: ReactNode }) => <p className="border-y border-line py-6 text-ash">{children}</p>;

const TONE: Partial<Record<OrderStatus, Tone>> = { accepted: "on", printing: "on", ready: "on", dispatched: "on", in_progress: "on", needs_customer: "problem", waitlisted: "problem", completed: "off", cancelled: "off", refunded: "off", delivered: "wait", awaiting_payment: "off" };
export const OrderStatusTag = ({ status, late }: { status: OrderStatus; late?: boolean }) => late ? <Status tone="problem">Late</Status> : <Status tone={TONE[status] ?? "wait"}>{status === "finding_maker" ? "Waiting for a maker" : status === "needs_customer" ? "Customer to decide" : STATUS_LABEL[status]}</Status>;
export const Actions = ({ children }: { children: ReactNode }) => <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">{children}</div>;
export const viewOf = <V extends Record<string, string>>(views: V, v: string | null, fallback: keyof V & string): keyof V & string => (v && Object.hasOwn(views, v) ? v : fallback);
export const pageOf = (v: string | null) => whole(v, 1, 500);
/** Where a maker or designer stands with us. */
export const ProviderStatus = ({ status, paused }: { status: "draft" | "pending_review" | "active" | "suspended"; paused: boolean }) =>
  status === "active" ? <Status tone={paused ? "wait" : "on"}>{paused ? "Paused by them" : "Live"}</Status> : <Status tone={status === "suspended" ? "problem" : status === "draft" ? "off" : "wait"}>{status === "suspended" ? "Suspended" : status === "draft" ? "Still setting up" : "To check"}</Status>;

const DID: Record<string, string> = {
  "maker.approved": "Approved a maker", "maker.returned": "Sent a maker back", "maker.suspended": "Suspended a maker", "maker.unsuspended": "Let a maker back", "designer.approved": "Approved a designer", "designer.returned": "Sent a designer back", "designer.suspended": "Suspended a designer", "designer.unsuspended": "Let a designer back",
  "printer.verified": "Passed a printer", "printer.rejected": "Turned down a printer", "design.published": "Listed a design", "design.hidden": "Took a design down", "design.resized": "Changed the size of a design", "design.featured": "Put a design on the homepage", "design.unfeatured": "Took a design off the homepage",
  "review.hidden": "Hid a review", "review.restored": "Restored a review", "report.actioned": "Acted on a report", "report.dismissed": "Dismissed a report", "refund.approved": "Approved a refund", "refund.declined": "Turned down a refund", "refund.sent-again": "Sent a refund again", "refund.by-hand": "Settled a refund another way", "transfer.retried": "Tried a payment again",
  "order.refunded": "Refunded an order", "order.finished": "Finished an order", "order.rematched": "Looked for another maker", "dispute.paid-anyway": "Paid after a lost dispute", "dispute.withheld": "Did not pay after a lost dispute",
  "source.enabled": "Started importing from a source", "source.disabled": "Stopped importing from a source", "source.synced": "Checked a source for new designs", "user.role": "Changed a role", "page.renamed": "Changed the name on their own page", "user.email": "Changed their own email", "user.email-link": "Sent a link to change an email", "account.closed": "Closed an account", "earnings.downloaded": "Downloaded the earnings list for the tax office", "email.sent-again": "Sent an email again", "job.retried": "Ran a task again",
};
export const did = (action: string) => DID[action] ?? action;

/** Answers a request, or refunds without one. Before posting, another maker may still take the job on, so only a full refund is safe. */
export function RefundActions({ orderId, asked, leftCents, partOk }: { orderId: string; asked?: string; leftCents: number; partOk: boolean }) {
  const all = money(leftCents), send: Record<string, string> = { ...(asked ? { id: asked, decision: "approve" } : { id: orderId }), ...(!partOk && { amount: (leftCents / 100).toFixed(2) }) };
  const fields: ActField[] = [
    ...(partOk ? [{ kind: "money" as const, name: "amount", label: "How much?", cents: leftCents, hint: `Up to ${all}. The full amount also stops the work.` }] : []),
    asked ? { kind: "note", name: "note", label: "Message to the customer", optional: true } : { kind: "note", name: "note", label: "Why?", hint: "The customer sees this." },
  ];
  return (
    <>
      <Act action={asked ? decideRefund : refund} send={send} label={asked ? "Refund them" : "Refund"} busy="Refunding" danger fields={fields} yes={partOk ? "Send the refund" : `Refund ${all}`} ask={partOk ? undefined : `This gives back all ${all} and stops the work. You can refund part of it once it has been posted.`} />
      {asked && <Act action={decideRefund} send={{ id: asked, decision: "decline" }} label="Turn it down" busy="Sending" fields={[{ kind: "note", name: "note", label: "Why not?", hint: "The customer sees this." }]} />}
    </>
  );
}

/** Stripe gives its reason as a sentence or as a code, such as `expired_or_canceled_card`. */
export const because = (reason: string) => `Stripe’s reason: ${reason.replaceAll("_", " ").replace(/[.!\s]*$/, ".")}`;

/** A refund that did not go through. The customer is still owed it, so it goes out again or they get it some other way. */
export function OwedRefund({ id, cents }: { id: string; cents: number }) {
  return (
    <Actions>
      <Act action={resendRefund} send={{ id }} label="Send it again" busy="Sending" />
      <Act action={refundedByHand} send={{ id }} label="They got it another way" busy="Saving" yes={`Mark ${money(cents)} as returned`} fields={[{ kind: "note", name: "note", label: "How did they get the money?", hint: "For example, by bank transfer on 3 March. The customer sees this. Look in Stripe first, in case the refund did go out." }]} />
    </Actions>
  );
}

export const TryNow = ({ orderId }: { orderId: string }) => <Act action={payAgain} send={{ id: orderId }} label="Try again now" busy="Trying" />;

/** What to know about a design that is or will be taken down: orders that were already paid for carry on. */
export const stillGoing = (n: number) => (n ? ` ${count(n, "paid order")} for it ${n === 1 ? "is" : "are"} still to be posted, and ${n === 1 ? "carries on unless it is" : "carry on unless they are"} refunded.` : "");
