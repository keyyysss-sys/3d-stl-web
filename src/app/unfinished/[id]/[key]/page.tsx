import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { count, money, when } from "@/lib/format";
import { Refused } from "@/server/errors";
import { unfinished } from "@/server/orders/unfinished";
import { PageHead } from "@/ui/bits";
import { CarryOn, StopReminders } from "./actions";

export const metadata: Metadata = { title: "Carry on ordering", referrer: "no-referrer", robots: { index: false } };

type Props = PageProps<"/unfinished/[id]/[key]">;
export default function Page(props: Props) {
  return <div className="wrap pb-20"><Suspense fallback={<div className="hold mt-12 h-72 max-w-xl" />}><Contents {...props} /></Suspense></div>;
}

async function Contents({ params, searchParams }: Props) {
  const { id, key } = await params, stop = (await searchParams).stop !== undefined;
  const u = await unfinished(id, key).catch((e) => { if (e instanceof Refused) return null; throw e; });
  if (!u) return <PageHead title="This link has run out">Orders nobody finished are deleted after a while. <Link href="/designs" className="link">Explore designs</Link> or <Link href="/upload" className="link">upload your file again</Link>.</PageHead>;
  if (stop) return (
    <>
      <PageHead title={u.reminders ? "Stop reminders" : "Reminders are off"}>{u.reminders ? "We will not remind you about unfinished orders again, unless you tick the box when you pay for another one." : "We will not remind you about unfinished orders. You still get emails about orders you have paid for."}</PageHead>
      <div className="flex flex-wrap items-center gap-6">{u.reminders && <StopReminders id={id} link={key} look="go" />}{!u.paid && u.prints.length > 0 && <Link href={`/unfinished/${id}/${key}`} className="link">Carry on ordering instead</Link>}</div>
    </>
  );
  if (u.paid || !u.prints.length) return <PageHead title="Nothing left to finish">{u.paid ? <>You have ordered {u.prints.length > 1 ? "these" : "this"} already. The email about your order has a link to it.</> : <>What was in it has been ordered since, or is no longer listed. <Link href="/designs" className="link">Explore designs</Link></>}</PageHead>;
  return (
    <>
      <PageHead title="You did not finish ordering">You started on {when(u.startedAt)}. Nothing was charged.</PageHead>
      <div className="max-w-xl">
        <ul className="figures border-t-2 border-ink">{u.prints.map((p, i) => <li key={i} className="flex items-baseline justify-between gap-6 border-b border-line py-3.5"><span className="font-bold">{p.quantity > 1 && `${p.quantity} × `}{p.title}</span><span>{money(p.totalCents)}</span></li>)}</ul>
        <p className="mt-3 text-sm text-ash">{count(u.prints.length, "print")}, with delivery. You see today’s price before you pay.</p>
        <CarryOn id={id} link={key} />
        {u.reminders && <div className="mt-12 border-t border-line pt-5 text-sm"><p>We sent you one email because you ticked the box for it.</p><StopReminders id={id} link={key} look="quiet" /></div>}
      </div>
    </>
  );
}
