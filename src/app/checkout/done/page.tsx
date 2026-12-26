import type { Metadata } from "next";
import { and, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { money } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { emailLive } from "@/server/email/outbox";
import { one } from "@/ui/searched";
import { inline } from "@/ui/words";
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
  const orders = await db.select({ code: schema.orders.code, title: schema.orders.title, totalCents: schema.orders.totalCents, price: schema.orders.price, parcelId: schema.orders.parcelId, brief: schema.designRequests.code }).from(schema.orders)
    .leftJoin(schema.projects, eq(schema.projects.id, schema.orders.projectId)).leftJoin(schema.designRequests, eq(schema.designRequests.id, schema.projects.requestId)).where(eq(schema.orders.checkoutId, c.id)).orderBy(schema.orders.id);
  if (c.status === "open") return <WaitForPayment id={c.id} email={emailLive() ? c.email : null} />;
  if (c.status === "expired") {
    // Somebody can pay in the last second before a page closes. Then they were charged, and saying otherwise would be a lie.
    const [taken] = await db.select({ provider: schema.payments.provider }).from(schema.payments).where(and(eq(schema.payments.checkoutId, c.id), inArray(schema.payments.status, ["succeeded", "partially_refunded", "refunded"]))), brief = orders[0]?.brief;
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl">{taken ? "Your payment came too late" : "That payment did not go through"}</h1>
        <p className="prose mt-4">{taken ? `We could no longer place this ${brief ? "project" : "order"}, so all ${money(c.totalCents)} goes back to the way you paid. ${taken.provider === "simulated" ? "This is a test site, so no money moved." : "Banks usually take 5 to 10 business days to show it."}` : `${brief ? "Nobody was hired" : "Nothing was ordered"} and you have not been charged.`} {brief ? "Your brief is saved, with the quotes you can still choose from." : "Your prints are still in your bag, or on their price pages."}</p>
        <Link href={brief ? `/requests/${brief}` : "/bag"} className="btn btn-plain mt-7">{brief ? "Back to your brief" : "Open your bag"}</Link>
      </div>
    );
  }
  if (orders.length === 1) redirect(`/orders/${orders[0].code}?new=1`);
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl">Thank you. {orders.length === 2 ? "Both are ordered." : `All\u00a0${orders.length} are ordered.`}</h1>
      <p className="prose mt-4">Each print has its own page, so you can follow it, message its maker and check it when it arrives.{orders.some((o) => o.parcelId) && " Prints from the same maker travel in one parcel."} {emailLive() ? `Your receipt is on its way to ${c.email}.` : "This test site does not send email. To come back, open this page’s address again in this browser."}</p>
      <ul className="mt-8 border-t-2 border-ink">
        {orders.map((o) => <li key={o.code}><Link href={`/orders/${o.code}`} className="flex items-baseline justify-between gap-6 border-b border-line py-4 hover:underline"><span><b>{o.title}</b> <span className="block text-sm text-ash">{o.code}, {inline(o.price.shippingLabel)}</span></span><span className="figures font-bold">{money(o.totalCents)}</span></Link></li>)}
      </ul>
      <p className="figures mt-4 flex items-baseline justify-between gap-6"><b>Paid</b><b className="text-2xl tracking-tight">{money(c.totalCents)}</b></p>
    </div>
  );
}
