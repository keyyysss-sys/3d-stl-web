import type { Metadata } from "next";
import { Suspense } from "react";
import { getViewer } from "@/server/auth/viewer";
import { bagView } from "@/server/bag";
import { emailLive } from "@/server/email/outbox";
import { paymentMode } from "@/server/payments/driver";
import { lastDelivery } from "@/server/quotes/view";
import { Empty, PageHead } from "@/ui/bits";
import { Bag } from "./bag";

export const metadata: Metadata = { title: "Your bag", robots: { index: false } };

export default function Page() {
  return <div className="wrap pb-20"><Suspense fallback={<div className="hold mt-12 h-96" />}><Contents /></Suspense></div>;
}

async function Contents() {
  const v = await getViewer();
  const [bag, last] = await Promise.all([bagView(v), lastDelivery(v)]);
  if (!bag.parcels.length && !bag.stuck.length) return <><PageHead title="Your bag" /><Empty title="Nothing in it yet" action={{ href: "/designs", label: "Explore designs" }}>Add a few prints and pay for them together. They stay here until you order or remove them.</Empty></>;
  return <Bag {...bag} mode={paymentMode()} emails={emailLive()} signedIn={!!v.user} who={{ name: last?.name ?? v.user?.name ?? "", email: last?.email ?? v.user?.email ?? "", line1: last?.shipTo?.line1 ?? "", line2: last?.shipTo?.line2 ?? "" }} />;
}
