import type { Metadata } from "next";
import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/server/auth/viewer";
import { studioPage } from "@/server/requests/designer-view";
import { designerForUser } from "@/server/requests/service";
import { specialisations } from "@/server/public";
import { SchoolNote } from "@/ui/school-note";
import { StudioForm } from "./profile-form";
import { Services } from "./services";
import { Portfolio } from "./work";

export const metadata: Metadata = { title: "Your page" };

export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><YourPage /></Suspense>;
}

async function YourPage() {
  const d = await designerForUser((await requireUser("/designer/profile")).userId);
  if (!d) redirect("/offer-design");
  const [{ studio, services, work }, kinds] = await Promise.all([studioPage(d), specialisations()]);
  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 pt-9"><h1 className="text-2xl">Your page</h1>{d.status === "active" && (d.pausedAt ? <p className="text-sm text-ash">Hidden while you are paused</p> : <Link href={`/designers/${d.slug}`} className="link text-sm">See it as customers do</Link>)}</div>
      <section className="mt-9" aria-labelledby="services"><h2 id="services" className="mb-4 text-xl">Services</h2><Services list={services} /></section>
      <section className="mt-14 border-t-[3px] border-ink pt-8" aria-labelledby="work"><h2 id="work" className="mb-5 text-xl">Your work</h2><Portfolio list={work} /></section>
      <section className="mt-14 border-t-[3px] border-ink pt-8" aria-labelledby="you"><h2 id="you" className="mb-6 text-xl">About you</h2><SchoolNote study={studio.study} className="mb-8" /><StudioForm studio={studio} kinds={kinds} /></section>
    </div>
  );
}
