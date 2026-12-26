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
import { one } from "@/ui/searched";
import { Desk } from "./desk";

export const metadata: Metadata = { title: "Your price", robots: { index: false } };

export default function Page({ params, searchParams }: PageProps<"/quote/[id]">) {
  return <Suspense fallback={<div className="wrap grid gap-10 py-10 lg:grid-cols-[1fr_27rem]" role="status" aria-label="Loading your price"><div className="hold aspect-[4/3]" /><div className="hold h-[34rem]" /></div>}><Load params={params} searchParams={searchParams} /></Suspense>;
}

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
