import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { pretendToOnboard } from "@/app/actions/simulated";
import { requireUser } from "@/server/auth/viewer";
import { paymentMode } from "@/server/payments/driver";
import { Form, Submit } from "@/ui/form";
import { one } from "@/ui/searched";

export const metadata: Metadata = { title: "Simulated payout set-up", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/pay/simulated-onboarding">) {
  return <div className="min-h-[70vh] bg-bed px-4 py-14 md:py-20"><Suspense fallback={<div className="hold mx-auto h-80 max-w-lg" />}><Sheet params={searchParams} /></Suspense></div>;
}

async function Sheet({ params }: { params: PageProps<"/pay/simulated-onboarding">["searchParams"] }) {
  const q = await params, account = one(q.account, 80);
  if (paymentMode() !== "simulated" || !account) notFound();
  await requireUser("/account");
  return (
    <div className="sign mx-auto max-w-lg p-7 sm:p-9">
      <h1 className="text-2xl">This is not a real payout account</h1>
      <p className="mt-3">On the live site, Stripe checks your identity and bank details on its own page. Stripe is not connected here, so this page stands in for it. Do not enter real details anywhere on a test site.</p>
      <Form action={pretendToOnboard} className="mt-6">
        <input type="hidden" name="account" value={account} /><input type="hidden" name="next" value={one(q.next, 500) ?? "/account"} />
        <Submit className="w-full" busy="Recording it">Pretend Stripe approved me</Submit>
      </Form>
    </div>
  );
}
