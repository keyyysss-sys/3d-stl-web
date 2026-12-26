import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getViewer } from "@/server/auth/viewer";
import { firstName } from "@/server/orders/maker-view";
import { designers, specialisations } from "@/server/public";
import { BriefForm } from "@/ui/brief-form";
import { PhotoDrawing } from "@/ui/photo-drawing";
import { one, Searched } from "@/ui/searched";
import { Track } from "@/ui/track";

export const metadata: Metadata = { title: "Fix or replace a part", description: "Send photos of a broken part. A designer rebuilds it and a printer near you makes it." };

export default function Page({ searchParams }: PageProps<"/brief/fix">) {
  return <Suspense fallback={<div className="wrap py-14"><div className="hold h-[80vh]" /></div>}><Fix params={searchParams} /></Suspense>;
}

async function Fix({ params }: { params: PageProps<"/brief/fix">["searchParams"] }) {
  const p = await params, q = one(p.q);
  const [kinds, people, v] = await Promise.all([specialisations(), designers({ limit: 200 }), getViewer()]);
  const ask = people.find((d) => d.id === one(p.ask)) ?? null;
  return (
    <>
      <Track event="brief_start" journey="brief" />
      {q && <Searched q={q} here="fix" />}
      <section className="bg-road">
        <div className="wrap grid items-center gap-x-14 gap-y-8 py-10 md:py-14 lg:grid-cols-[6fr_6fr]">
          <div>
            <h1 className="text-4xl">Fix or replace a part</h1>
            <p className="mt-5 max-w-lg text-lg">Send a few photos and the sizes you can measure. A designer rebuilds the part, you check it, and it goes straight to a printer near you.</p>
            <p className="mt-4 max-w-lg text-sm text-ash">Already know what it is? <Link href="/designs?in=parts" className="link">Look through ready-made parts</Link> first. It is quicker and cheaper.</p>
          </div>
          <PhotoDrawing />
        </div>
      </section>
      <div className="wrap grid gap-x-16 gap-y-12 pt-12 pb-24 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <BriefForm fix words={q} specialisationId={kinds.find((k) => k.id === one(p.for))?.id ?? null} kinds={kinds.map((k) => ({ id: k.id, name: k.name }))} ask={ask && { id: ask.id, name: ask.displayName }} service={null} name={v.user && firstName(v.user.name)} />
        <aside className="lg:border-l lg:border-line lg:pl-10">
          <h2 className="text-lg">Before you start</h2>
          <ul className="mt-3 grid gap-4 text-sm">
            <li><b>Keep the pieces.</b> Even crumbs show how thick it was and where it cracked.</li>
            <li><b>Look for a part number.</b> It is often moulded on the back, and tells a designer the exact shape.</li>
            <li><b>Printed plastic has limits.</b> It is not right for parts that stop someone being hurt, touch mains power, hold gas or pressure, or run very hot. Buy those from the manufacturer.</li>
            <li><b>Some parts are protected.</b> A design may be registered by whoever made the product. Your designer can tell you if that looks likely.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}
