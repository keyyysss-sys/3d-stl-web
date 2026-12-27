import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { emailLive } from "@/server/email/outbox";
import { Refused } from "@/server/errors";
import { paymentMode } from "@/server/payments/driver";
import { getPlace } from "@/server/place";
import { quoteLink } from "@/server/quotes/service";
import { lastDelivery, quoteView, type QuoteView } from "@/server/quotes/view";
import { Block, Holding, Line, LinesHold, SheetHold } from "@/ui/hold";
import { one } from "@/ui/searched";
import { Desk } from "./desk";

export const metadata: Metadata = { title: "Your price", robots: { index: false } };

export default function Page({ params, searchParams }: PageProps<"/quote/[id]">) {
  return <Suspense fallback={<Coming />}><Load params={params} searchParams={searchParams} /></Suspense>;
}

const Coming = () => (
  <Holding>
    <div className="wrap grid grid-cols-1 gap-x-12 gap-y-8 pt-6 pb-32 lg:grid-cols-[minmax(0,1fr)_27rem] lg:grid-rows-[auto_1fr] lg:pb-20">
      <div><Line className="w-96 max-w-full text-2xl" /><Line className="mt-1.5 w-72 max-w-full text-sm" /><Block className="mt-4 aspect-[4/3] sm:aspect-[16/10]" /></div>
      <SheetHold className="self-start px-5 py-6 sm:px-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"><Line className="w-48 text-xl" /><Line className="mt-2 w-56 text-sm" />{[0, 1, 2].map((i) => <Block key={i} className={i ? "mt-2 h-16" : "mt-10 h-16"} />)}<LinesHold n={4} className="mt-6" /><div className="mt-4 flex justify-between"><Line className="w-16" /><Line className="w-32 text-2xl" /></div><Block className="mt-8 h-13" /></SheetHold>
      <div className="mt-2"><Line className="mb-3 w-28 text-lg" /><div className="grid gap-2 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Block key={i} className="h-24" />)}</div></div>
    </div>
  </Holding>
);

async function Load({ params, searchParams }: PageProps<"/quote/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const v = await getViewer();
  let view: QuoteView;
  try {
    view = await quoteView(v, id.data);
  } catch (e) {
    if (e instanceof Refused && e.status === 404) notFound();
    throw e;
  }
  if (view.orderCode) redirect(`/orders/${view.orderCode}`);
  const wanted = one((await searchParams).with, 80);
  const [last, place, [asked]] = await Promise.all([lastDelivery(v), getPlace(), wanted ? db.select({ name: schema.makers.displayName, slug: schema.makers.slug }).from(schema.makers).where(eq(schema.makers.slug, wanted)) : []]);
  return (
    <Desk
      first={view} link={v.user ? null : quoteLink(id.data)} mode={paymentMode()} emails={emailLive()} asked={asked ?? null} place={place && { suburb: place.suburb, state: place.state, postcode: place.postcode }}
      who={{ name: last?.name ?? v.user?.name ?? "", email: last?.email ?? v.user?.email ?? "", line1: last?.shipTo?.line1 ?? "", line2: last?.shipTo?.line2 ?? "", suburb: last?.shipTo ? { suburb: last.shipTo.suburb, state: last.shipTo.state, postcode: last.shipTo.postcode } : null }}
    />
  );
}
