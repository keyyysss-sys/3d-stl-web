import type { Metadata } from "next";
import { Suspense } from "react";
import { getViewer } from "@/server/auth/viewer";
import { bagIds } from "@/server/bag";
import { emailLive } from "@/server/email/outbox";
import { paymentMode } from "@/server/payments/driver";
import { parcelsOf } from "@/server/quotes/parcels";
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
  const ready = items.filter((i) => i.status === "priced" && i.price && !i.over && !i.lost);
  const [last, parcels] = await Promise.all([lastDelivery(v), parcelsOf(ready)]);
  return <Bag parcels={parcels} stuck={items.filter((i) => !ready.includes(i))} payFor={ready.map((i) => i.id)} mode={paymentMode()} emails={emailLive()} signedIn={!!v.user} who={{ name: last?.name ?? v.user?.name ?? "", email: last?.email ?? v.user?.email ?? "", line1: last?.shipTo?.line1 ?? "", line2: last?.shipTo?.line2 ?? "" }} />;
}
