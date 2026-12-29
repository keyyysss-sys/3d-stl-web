import type { Metadata } from "next";
import { Agree } from "@/ui/agree";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { env } from "@/server/env";
import { PageHead } from "@/ui/bits";
import { ModelDrop } from "@/ui/drop";
import { one, Searched } from "@/ui/searched";

export const metadata: Metadata = { title: "Upload a 3D file", description: "Drop an STL, 3MF, OBJ or STEP file and get a full price from a maker near you. No account needed." };

async function Said({ params }: { params: PageProps<"/upload">["searchParams"] }) {
  const q = one((await params).q);
  return q && <Searched q={q} here="upload" />;
}

/** The limit is a setting of the server, so it is not known yet when the page is built. Only these words may come late: a box that is replaced loses the file somebody already chose in it. */
async function Limit() {
  await io();
  return <>, up to {env().MAX_UPLOAD_MB} MB</>;
}

const NOTES: [string, string][] = [
  ["We measure it", "Size, volume, and whether the surface is closed. If something is wrong we tell you what."],
  ["A slicer prices it", "OrcaSlicer prepares your part for the exact printer that will make it. The time and plastic in your price come from that run, not from a rule of thumb."],
  ["It is not published", "Your file never appears on the site. You can open it, and so can a maker we offer the job to or ask for a price, and our staff when something needs checking."],
];

export default function Page({ searchParams }: PageProps<"/upload">) {
  return (
    <>
      <Suspense><Said params={searchParams} /></Suspense>
      <div className="wrap pb-20">
        <PageHead title="Upload a 3D file">You will see the price before you tell us who you are.</PageHead>
        <ModelDrop limit={<Suspense><Limit /></Suspense>} />
        <Agree by="uploading a file" also="you are allowed to have it printed" />
        <dl className="mt-12 grid gap-x-10 gap-y-8 md:grid-cols-3">
          {NOTES.map(([t, d]) => <div key={t} className="border-t-[3px] border-ink pt-4"><dt className="text-lg font-extrabold tracking-tight">{t}</dt><dd className="mt-2 font-text text-[1.0625rem] leading-relaxed">{d}</dd></div>)}
        </dl>
        <div className="mt-14 flex flex-wrap items-baseline gap-x-8 gap-y-3 border-t-2 border-ink pt-6">
          <p className="text-lg font-bold max-sm:w-full">No file yet?</p>
          <Link href="/designs" className="link">Choose a ready-made design</Link><Link href="/brief" className="link">Have something designed</Link><Link href="/brief/fix" className="link">Have a broken part remade</Link><Link href="/prohibited" className="link">What we will not print</Link>
        </div>
      </div>
    </>
  );
}
