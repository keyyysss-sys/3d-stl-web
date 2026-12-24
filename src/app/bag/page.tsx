import type { Metadata } from "next";
import { Suspense } from "react";
import { getViewer } from "@/server/auth/viewer";
import { bagIds } from "@/server/bag";
import { paymentMode } from "@/server/payments/driver";
import { lastDelivery, quoteView } from "@/server/quotes/view";
import { Empty, PageHead } from "@/ui/bits";
import { Bag } from "./bag";

export const metadata: Metadata = { title: "Your bag", robots: { index: false } };

export default function Page() {
  return <div className="wrap pb-20"><Suspense fallback={<div className="hold mt-12 h-96" />}><Contents /></Suspense></div>;
}

async function Contents() {
  const v = await getViewer();
  const items = await Promise.all((await bagIds(v)).map((id) => quoteView(v, id, 0)));
  if (!items.length) return <><PageHead title="Your bag" /><Empty title="Nothing in it yet" action={{ href: "/designs", label: "Explore designs" }}>Add a few prints and pay for them together. They stay here until you order or remove them.</Empty></>;
  const last = await lastDelivery(v);
  return <Bag items={items} mode={paymentMode()} who={{ name: last?.name ?? v.user?.name ?? "", email: last?.email ?? v.user?.email ?? "", line1: last?.shipTo?.line1 ?? "", line2: last?.shipTo?.line2 ?? "" }} />;
}
