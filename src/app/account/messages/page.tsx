import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cx } from "@/lib/cx";
import { when } from "@/lib/format";
import { requireUser } from "@/server/auth/viewer";
import { inbox, LISTED } from "@/server/messages/service";
import { Empty, Status } from "@/ui/bits";
import { Holding, RowsHold } from "@/ui/hold";
import { KeepFresh } from "@/ui/keep-fresh";

export const metadata: Metadata = { title: "Messages" };

export default function Page() {
  return <Suspense fallback={<Holding><h1 className="mt-10 mb-6 text-2xl">Messages</h1><RowsHold n={6} className="max-w-4xl" /></Holding>}><Inbox /></Suspense>;
}

type Row = Awaited<ReturnType<typeof inbox>>[number];
const hrefOf = (t: Row) => t.side === "provider" ? (t.kind === "order" ? `/maker/jobs/${t.code}` : `/designer/requests/${t.code}`) : t.kind === "order" ? `/orders/${t.code}` : `/requests/${t.code}${t.other_slug ? `?chat=${t.other_slug}` : ""}`;

async function Inbox() {
  const list = await inbox((await requireUser("/account/messages")).userId);
  return (
    <>
      <KeepFresh seconds={30} />
      <h1 className="mt-10 mb-6 text-2xl">Messages</h1>
      {list.length ? (
        <ul className="max-w-4xl border-t-2 border-ink">
          {list.map((t) => (
            <li key={t.id} className="border-b border-line">
              <Link href={`${hrefOf(t)}#messages`} className="group grid gap-x-8 gap-y-1 py-4 sm:grid-cols-[13rem_minmax(0,1fr)_auto] sm:items-baseline">
                <span className="flex items-baseline gap-2.5 font-extrabold tracking-tight group-hover:underline">{t.other}{t.unread && <Status>New</Status>}</span>
                <span className="min-w-0"><span className="block text-sm text-ash">{t.title}{t.side === "provider" && ", a job for you"}</span><span className={cx("line-clamp-2 break-words", t.unread && "font-bold")}>{t.preview || "Sent a file"}</span></span>
                <time dateTime={new Date(t.last_at).toISOString()} className="figures text-sm text-ash">{when(t.last_at)}</time>
              </Link>
            </li>
          ))}
        </ul>
      ) : <Empty title="No messages yet" action={{ href: "/designs", label: "Explore designs" }}>When a maker accepts your order, or you send a brief to a designer, you can talk to them on that page. Every conversation is listed here.</Empty>}
      {list.length === LISTED && <p className="mt-5 text-sm">These are your {LISTED} newest conversations. Older ones are on the page of their order or brief.</p>}
    </>
  );
}
