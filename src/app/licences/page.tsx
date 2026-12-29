import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { licences, sources } from "@/server/public";
import { PageHead } from "@/ui/bits";

export const metadata: Metadata = { title: "Design licences", description: "Which 3D designs we can sell you a print of, which we cannot, and where every design here comes from." };

export default function Page() {
  return (
    <div className="wrap pb-20 md:pb-28">
      <PageHead title="Who says we can print it?">A design belongs to the person who drew it. We sell a print only when they, or the licence they chose, allow it. Every design page names its creator and its licence.</PageHead>
      <Suspense fallback={<div className="hold h-[50rem]" />}><Permits /></Suspense>
    </div>
  );
}

type Licence = Awaited<ReturnType<typeof licences>>[number];
const NC = ["cc-by-nc", "cc-by-nc-sa", "cc-by-nc-nd"];
const ORDER = ["original", "authorised", "cc0", "cc-by", "cc-by-sa", "cc-by-nd", "nasa"];

function Table({ caption, rows }: { caption: string; rows: Licence[] }) {
  return (
    <table className="data table-fixed max-md:block max-md:[&_tbody]:block">
      <caption className="text-left max-md:mb-3 max-md:block"><h2 className="text-2xl">{caption}</h2></caption>
      <thead className="max-md:hidden"><tr><th>Licence</th><th className="w-52">Credit the creator</th><th className="w-52">Change the design</th></tr></thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.id} id={l.id} className="scroll-mt-6 target:bg-desk max-md:block max-md:border-t-2 max-md:border-ink max-md:py-4 max-md:last:border-b-2">
            <td className="max-md:block max-md:border-0! max-md:p-0!"><h3 className="text-lg leading-tight">{l.name}</h3><p className="mt-1 max-w-prose font-text text-[1.0625rem] leading-relaxed">{l.summary}</p>{l.url.startsWith("http") && <p className="mt-1"><a href={l.url} className="link">Read the {l.id === "nasa" ? "guidelines" : "licence"}<span className="sr-only"> for {l.name}</span></a></p>}</td>
            <td className="max-md:mt-2 max-md:block max-md:border-0! max-md:p-0!"><span className="text-ash md:hidden">Credit the creator: </span>{l.requiresAttribution ? "Needed" : "Not needed"}</td>
            <td className="max-md:block max-md:border-0! max-md:p-0!"><span className="text-ash md:hidden">Change the design: </span>{l.allowsChanges ? "Allowed" : "Not allowed"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

async function Permits() {
  await io();
  const [all, places] = await Promise.all([licences(), sources()]);
  const yes = all.filter((l) => l.allowsPaidPrinting).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)), no = all.filter((l) => !l.allowsPaidPrinting).sort((a, b) => NC.indexOf(a.id) - NC.indexOf(b.id));
  return (
    <>
      <Table caption="We can sell you a print" rows={yes} />
      <section className="mt-14 md:mt-16" aria-labelledby="no">
        <h2 id="no" className="text-2xl">We can’t</h2>
        <ul className="mt-3 border-t-2 border-ink">
          <li className="border-b border-line py-4"><h3 className="text-lg leading-tight">Marked NonCommercial</h3><p className="mt-1 max-w-prose font-text text-[1.0625rem] leading-relaxed">The creator has said nobody may make money from it, and we charge for prints.</p><ul className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1">{no.map((l) => <li key={l.id} id={l.id} className="scroll-mt-28 target:bg-desk"><a href={l.url} className="link">{l.name}</a></li>)}</ul></li>
          <li className="border-b border-line py-4"><h3 className="text-lg leading-tight">No licence at all</h3><p className="mt-1 max-w-prose font-text text-[1.0625rem] leading-relaxed">No licence means no permission. Ask the creator to list the design here, or to tell you in writing that you may have it printed.</p></li>
        </ul>
      </section>
      <div className="mt-16 grid gap-x-16 gap-y-10 border-t-2 border-ink pt-10 md:mt-24 md:grid-cols-2">
        <section aria-labelledby="own"><h2 id="own" className="text-2xl">When you upload a file yourself</h2><p className="prose mt-4">If you drew it, it is yours to print. If you downloaded it, check what its licence says first. A file marked “NonCommercial” is a grey area once you pay somebody to print it, so ask whoever drew it.</p></section>
        <section aria-labelledby="yours"><h2 id="yours" className="text-2xl">Is something here yours?</h2><p className="prose mt-4">If you drew a design that is listed here and did not agree to it, open it and choose “Report this design”. A person reads every report and takes down what should not be here. If you would like it listed properly, under your name, <Link href="/sell-designs" className="link">do it yourself</Link>.</p></section>
      </div>
      <section className="mt-16 md:mt-24" aria-labelledby="from">
        <h2 id="from" className="text-2xl">Where the designs come from</h2>
        <ul className="mt-6 border-t-2 border-ink">
          {places.map((p) => (
            <li key={p.id} className="grid gap-x-10 gap-y-1.5 border-b border-line py-5 md:grid-cols-[16rem_minmax(0,1fr)_10rem]">
              <h3 className="text-lg">{p.homepage.startsWith("http") ? <a href={p.homepage} className="hover:underline">{p.name}</a> : <Link href={p.homepage} className="hover:underline">{p.name}</Link>}</h3>
              <p className="max-w-prose font-text text-[1.0625rem] leading-relaxed">{p.permission} {p.termsUrl && <a href={p.termsUrl} className="link">Read the terms<span className="sr-only"> of {p.name}</span></a>}</p>
              <p className="text-sm font-bold md:text-right">{p.kind === "link_only" ? "Not listed here" : "Listed here"}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
