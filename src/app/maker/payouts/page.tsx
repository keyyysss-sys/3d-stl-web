import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { makerForUser } from "@/server/orders/core";
import { earnings } from "@/server/orders/maker-view";
import { freshAccount } from "@/server/payments/service";
import { Earnings } from "@/ui/earnings";
import { one } from "@/ui/searched";
import { Seen } from "@/ui/seen";

export const metadata: Metadata = { title: "Earnings" };

export default function Page(p: PageProps<"/maker/payouts">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Payouts {...p} /></Suspense>;
}

async function Payouts({ searchParams }: PageProps<"/maker/payouts">) {
  const q = await searchParams, { userId } = await requireUser("/maker/payouts");
  if (!(await makerForUser(db, userId))) redirect("/sell");
  if (one(q.back)) await freshAccount(userId);
  return <><Seen path="/maker/payouts" /><Earnings e={await earnings(userId, "print")} page="maker" back={!!one(q.back)} again={!!one(q.again)} job={(c) => `/maker/jobs/${c}`} /></>;
}
