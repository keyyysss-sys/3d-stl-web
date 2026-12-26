import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { pretendToPay } from "@/app/actions/simulated";
import { money } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { paymentMode } from "@/server/payments/driver";
import { Form, Submit } from "@/ui/form";
import { MatPage, sheetOfPaper } from "@/ui/gate";
import { one } from "@/ui/searched";

export const metadata: Metadata = { title: "Simulated payment", robots: { index: false } };

export default function Page(p: PageProps<"/pay/simulated/[sessionId]">) {
  return <MatPage><Suspense fallback={<div className="hold mx-auto h-80 max-w-lg" />}><Sheet {...p} /></Suspense></MatPage>;
}

async function Sheet({ params, searchParams }: PageProps<"/pay/simulated/[sessionId]">) {
  const { sessionId } = await params, q = await searchParams, v = await getViewer();
  const [row] = await db.select({ p: schema.payments, c: schema.checkouts }).from(schema.payments).innerJoin(schema.checkouts, eq(schema.checkouts.id, schema.payments.checkoutId)).where(eq(schema.payments.sessionId, sessionId));
  if (paymentMode() !== "simulated" || !row || !(row.c.visitorId === v.visitorId || (v.userId && row.c.userId === v.userId))) notFound();
  const back = one(q.back, 500), next = one(q.next, 500) ?? "/";
  const local = back ? new URL(back, "http://x").pathname : "/bag";
  return (
    <div className={`${sheetOfPaper} max-w-lg`}>
      <h1 className="text-2xl">This is not a real payment</h1>
      <p className="mt-3">Stripe is not connected on this test site, so this page stands in for it. No card is asked for and no money moves. Orders made this way are marked as simulated everywhere they appear.</p>
      <p className="figures mt-6 flex items-baseline justify-between border-t-2 border-ink pt-4"><b>Amount</b><b className="text-2xl tracking-tight">{money(row.p.amountCents)}</b></p>
      <Form action={pretendToPay} className="mt-6">
        <input type="hidden" name="sessionId" value={sessionId} /><input type="hidden" name="next" value={next} />
        <Submit className="w-full" busy="Recording it">Pretend I paid</Submit>
      </Form>
      <a href={local} className="btn-quiet mt-2 inline-flex min-h-11 items-center">Go back without paying</a>
    </div>
  );
}
