import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { BRAND, LEGAL } from "@/config";
import { PageHead } from "@/ui/bits";
import { Blank, Contact, DraftNotice } from "@/ui/clauses";

export const metadata: Metadata = { title: "Contact", description: `Who runs ${BRAND.name}, how to write to us, and the quickest way to get help.` };

const HELP: [string, React.ReactNode][] = [
  ["About an order", <>Open it from the link in any email about it. You can write to the maker there, cancel, or tell us that something is wrong. No account needed. <Link href="/refunds" className="link">How refunds work</Link></>],
  ["About a design project", "Open the project and write to your designer there. If you cannot agree, report a problem on the same page and a person on our team steps in."],
  ["Something here should not be", <>Every design and review has a report button, and a person reads every report. <Link href="/licences#yours" className="link">When a design is yours</Link></>],
  ["What we know about you", <>See it, change it or delete it on <Link href="/account/settings" className="link">your settings page</Link>. Without an account, write to us. <Link href="/privacy#ask" className="link">Your rights</Link></>],
];

export default function Page() {
  return (
    <div className="wrap pb-20 md:pb-28">
      <PageHead title="Contact">Who runs this site, and the quickest way to get help.</PageHead>
      <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="help">
          <h2 id="help" className="text-2xl">Quickest for most things</h2>
          <dl className="mt-6 border-t-2 border-ink">{HELP.map(([t, d]) => <div key={t} className="grid gap-x-8 gap-y-1 border-b border-line py-5 sm:grid-cols-[13rem_minmax(0,1fr)]"><dt className="font-bold">{t}</dt><dd>{d}</dd></div>)}</dl>
        </section>
        <section aria-labelledby="who" className="self-start">
          <h2 id="who" className="text-2xl">Write to us</h2>
          <div className="mt-6 border-t-2 border-ink pt-5"><Suspense fallback={<div className="hold h-64" />}><Us /></Suspense></div>
        </section>
      </div>
    </div>
  );
}

async function Us() {
  await io();
  return (
    <>
      <p className="text-lg break-words"><Contact /></p>
      <p className="mt-2 text-sm text-ash">A person reads it. If somebody was hurt, say so in the first line.</p>
      <dl className="mt-6 grid gap-3 text-sm">
        <div><dt className="font-bold">Business</dt><dd><Blank value={LEGAL.name} what="business name" /></dd></div>
        <div><dt className="font-bold">ABN</dt><dd className="figures"><Blank value={LEGAL.abn} what="ABN" /></dd></div>
        <div><dt className="font-bold">Post</dt><dd><Blank value={LEGAL.address} what="postal address" /></dd></div>
      </dl>
      <DraftNotice className="mt-8" />
    </>
  );
}
