import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { makerForUser } from "@/server/orders/core";
import { ratesOf } from "@/server/orders/maker-view";
import { ProfileForm } from "./profile-form";
import { RatesForm } from "./rates-form";

export const metadata: Metadata = { title: "Profile and postage" };

export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Settings /></Suspense>;
}

async function Settings() {
  const m = await makerForUser(db, (await requireUser("/maker/settings")).userId);
  if (!m) redirect("/sell");
  const rates = await ratesOf(m.id);
  return (
    <div className="max-w-3xl">
      {m.offersShipping && <section className="pt-9 pb-14" aria-labelledby="post"><h1 id="post" className="mb-5 text-2xl">Postage prices</h1><RatesForm key={rates.map((r) => r.id).join()} rates={rates} state={m.state} /></section>}
      <section className={m.offersShipping ? "border-t-[3px] border-ink pt-8" : "pt-9"} aria-labelledby="you"><h2 id="you" className="mb-6 text-2xl">Your profile</h2><ProfileForm profile={m} /></section>
    </div>
  );
}
