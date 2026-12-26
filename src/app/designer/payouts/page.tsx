import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth/viewer";
import { earnings } from "@/server/orders/maker-view";
import { freshAccount } from "@/server/payments/service";
import { designerForUser } from "@/server/requests/service";
import { Earnings } from "@/ui/earnings";
import { one } from "@/ui/searched";
import { Seen } from "@/ui/seen";

export const metadata: Metadata = { title: "Earnings" };

export default function Page(p: PageProps<"/designer/payouts">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Payouts {...p} /></Suspense>;
}

async function Payouts({ searchParams }: PageProps<"/designer/payouts">) {
  const q = await searchParams, { userId } = await requireUser("/designer/payouts");
  if (!(await designerForUser(userId))) redirect("/offer-design");
  if (one(q.back)) await freshAccount(userId);
  return <><Seen path="/designer/payouts" /><Earnings e={await earnings(userId, "design")} page="designer" back={!!one(q.back)} again={!!one(q.again)} job={(c) => `/designer/projects/${c}`} /></>;
}
