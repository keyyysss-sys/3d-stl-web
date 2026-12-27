import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { getViewer } from "@/server/auth/viewer";
import { firstName } from "@/server/orders/maker-view";
import { designers, specialisations } from "@/server/public";
import { PageHead } from "@/ui/bits";
import { BriefForm } from "@/ui/brief-form";
import { one, Searched } from "@/ui/searched";
import { Track } from "@/ui/track";

export const metadata: Metadata = { title: "Get something designed", description: "Describe what you need, compare quotes from designers, and have the finished part printed nearby." };

export default function Page({ searchParams }: PageProps<"/brief">) {
  return <Suspense fallback={<div className="wrap py-14"><div className="hold h-[80vh]" /></div>}><Brief params={searchParams} /></Suspense>;
}

async function Brief({ params }: { params: PageProps<"/brief">["searchParams"] }) {
  const p = await params, q = one(p.q);
  const [kinds, people, v] = await Promise.all([specialisations(), designers({ limit: 200 }), getViewer()]);
  const ask = people.find((d) => d.id === one(p.ask)) ?? null, service = ask?.services.find((s) => s.id === one(p.service)) ?? null;
  const kind = kinds.find((k) => k.id === one(p.for))?.id ?? ask?.specs[0]?.id ?? null;
  return (
    <>
      <Track event="brief_start" journey="brief" />
      {q && <Searched q={q} here="brief" />}
      <div className="wrap pb-24">
        <PageHead title={ask ? `Ask ${ask.displayName}` : "Get something designed"}>Describe it in your own words. You do not need to know anything about 3D printing.</PageHead>
        <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <BriefForm words={q} specialisationId={kind} kinds={kinds.map((k) => ({ id: k.id, name: k.name }))} ask={ask && { id: ask.id, name: ask.displayName }} service={service?.title ?? null} name={v.user && firstName(v.user.name)} />
          <aside className="lg:border-l lg:border-line lg:pl-10">
            <h2 className="text-lg">What happens next</h2>
            <ol className="mt-3 grid list-decimal gap-3 pl-5 text-sm marker:font-bold">
              <li>You pick up to five designers: students, hobbyists or professionals. Only they can read your brief.</li>
              <li>Each one replies with a price, a date and exactly what is included.</li>
              <li>You choose one and pay. The designer gets the money after you approve the files.</li>
              <li>Press one button to have the finished design printed near you.</li>
            </ol>
            <p className="mt-8 border-t border-line pt-5 text-sm"><b>Something broken?</b> <Link href="/brief/fix" className="link">Use the repair form</Link>. It asks for the photos and sizes a designer needs to rebuild a part.</p>
            <p className="mt-5 text-sm text-ash">Some things we cannot help make. <Link href="/prohibited" className="link">See the list</Link>.</p>
          </aside>
        </div>
      </div>
    </>
  );
}
