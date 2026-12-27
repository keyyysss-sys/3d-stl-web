import type { Metadata } from "next";
import { Suspense } from "react";
import { getViewer } from "@/server/auth/viewer";
import { bagView } from "@/server/bag";
import { emailLive } from "@/server/email/outbox";
import { paymentMode } from "@/server/payments/driver";
import { lastDelivery } from "@/server/quotes/view";
import { Empty, PageHead } from "@/ui/bits";
import { Block, HeadHold, Holding, Line, LinesHold, SheetHold } from "@/ui/hold";
import { Bag } from "./bag";

export const metadata: Metadata = { title: "Your bag", robots: { index: false } };

export default function Page() {
  return <div className="wrap pb-20"><Suspense fallback={<Coming />}><Contents /></Suspense></div>;
}

const Coming = () => (
  <Holding>
    <HeadHold title="Your bag" />
    <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="border-t-2 border-ink">{[0, 1].map((i) => <div key={i} className="grid grid-cols-[5.5rem_1fr] gap-x-5 border-b border-line py-6 sm:grid-cols-[8rem_1fr]"><Block className="aspect-square" /><div><Line className="w-1/2 text-lg" /><Line className="mt-1 w-1/3 text-sm" /><Block className="mt-3 h-11 w-40" /></div></div>)}</div>
      <SheetHold className="self-start px-5 py-6 sm:px-6"><LinesHold n={2} /><div className="mt-3 flex justify-between"><Line className="w-16" /><Line className="w-32 text-2xl" /></div><Block className="mt-6 h-13" /></SheetHold>
    </div>
  </Holding>
);

async function Contents() {
  const v = await getViewer();
  const [bag, last] = await Promise.all([bagView(v), lastDelivery(v)]);
  if (!bag.parcels.length && !bag.stuck.length) return <><PageHead title="Your bag" /><Empty title="Nothing in it yet" action={{ href: "/designs", label: "Explore designs" }}>Add a few prints and pay for them together. They stay here until you order or remove them.</Empty></>;
  return <Bag {...bag} mode={paymentMode()} emails={emailLive()} signedIn={!!v.user} who={{ name: last?.name ?? v.user?.name ?? "", email: last?.email ?? v.user?.email ?? "", line1: last?.shipTo?.line1 ?? "", line2: last?.shipTo?.line2 ?? "" }} />;
}
