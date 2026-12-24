import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { money } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { one } from "@/ui/searched";
import { WaitForPayment } from "./wait";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/checkout/done">) {
  return <div className="wrap min-h-[60vh] py-14"><Suspense fallback={<div className="hold h-72" />}><Outcome params={searchParams} /></Suspense></div>;
}

async function Outcome({ params }: { params: PageProps<"/checkout/done">["searchParams"] }) {
  const id = z.uuid().safeParse(one((await params).c));
  if (!id.success) notFound();
  const v = await getViewer();
  const [c] = await db.select().from(schema.checkouts).where(eq(schema.checkouts.id, id.data));
  if (!c || !(c.visitorId === v.visitorId || (v.userId && c.userId === v.userId))) notFound();
  const orders = await db.select({ code: schema.orders.code, title: schema.orders.title, totalCents: schema.orders.totalCents }).from(schema.orders).where(and(eq(schema.orders.checkoutId, c.id))).orderBy(schema.orders.createdAt);
  if (c.status === "open") return <WaitForPayment id={c.id} />;
  if (c.status === "expired") return (
    <div className="max-w-xl"><h1 className="text-3xl">That payment did not go through</h1><p className="prose mt-4">Nothing was ordered and you have not been charged. Your prints are still in your bag, or on their price pages.</p><Link href="/bag" className="btn btn-plain mt-7">Open your bag</Link></div>
  );
  if (orders.length === 1) redirect(`/orders/${orders[0].code}?new=1`);
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl">Thank you. All {orders.length} are ordered.</h1>
      <p className="prose mt-4">Each print is its own order, because each may go to a different maker. We sent the details to {c.email}.</p>
      <ul className="mt-8 border-t-2 border-ink">
        {orders.map((o) => <li key={o.code}><Link href={`/orders/${o.code}`} className="flex items-baseline justify-between gap-6 border-b border-line py-4 hover:underline"><span><b>{o.title}</b> <span className="text-sm text-ash">{o.code}</span></span><span className="figures font-bold">{money(o.totalCents)}</span></Link></li>)}
      </ul>
    </div>
  );
}
