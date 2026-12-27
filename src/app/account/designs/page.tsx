import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { count, date } from "@/lib/format";
import { listingsBy } from "@/server/account";
import { requireUser } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { Empty, Notice, Status, type Tone } from "@/ui/bits";
import { Holding, RowsHold } from "@/ui/hold";
import { Tile } from "@/ui/look";
import { Seen } from "@/ui/seen";
import { TakeDown } from "./take-down";

export const metadata: Metadata = { title: "Your designs" };

export default function Page(p: PageProps<"/account/designs">) {
  return <Suspense fallback={<Holding><h1 className="mt-10 mb-6 text-2xl">Your designs</h1><RowsHold n={3} picture="w-28" /></Holding>}><Listings {...p} /></Suspense>;
}

type Row = Awaited<ReturnType<typeof listingsBy>>[number];
function stateOf(d: Row): { tone: Tone; say: string; more: string } {
  if (d.status === "published") return { tone: "on", say: "Listed", more: d.allowsPaidPrinting ? "Anyone can have it printed." : "Shown with a link to the original. Its licence does not allow paid printing." };
  if (d.status === "hidden") return d.note ? { tone: "problem", say: "Not listed", more: d.note } : { tone: "off", say: "Taken down", more: "You took this down." };
  if (d.reading === "failed") return { tone: "problem", say: "File problem", more: d.readError ?? "We could not read the 3D file. Upload a fixed one." };
  return { tone: "wait", say: "Being checked", more: d.reading === "ready" ? "The file reads well. A person still has to look at the licence and pictures." : "Reading the 3D file now." };
}

async function Listings({ searchParams }: PageProps<"/account/designs">) {
  const { sent } = await searchParams, list = await listingsBy((await requireUser("/account/designs")).userId);
  return (
    <>
      <Seen path="/account/designs" />
      <div className="mt-10 mb-6 flex flex-wrap items-center justify-between gap-4"><h1 className="text-2xl">Your designs</h1>{list.length > 0 && <Link href="/sell-designs" className="btn btn-sm btn-plain">List another design</Link>}</div>
      {sent === "1" && list[0]?.status === "pending_review" && <Notice className="mb-6" title="Sent for checking">We look at the file, the picture and the licence by hand, then let you know here{emailLive() && " and by email"}.</Notice>}
      {list.length ? (
        <ul className="border-t-2 border-ink">
          {list.map((d) => {
            const s = stateOf(d);
            return (
              <li key={d.id} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-5 gap-y-2 border-b border-line py-5 sm:grid-cols-[7rem_minmax(0,1fr)_12rem]">
                <Tile look={{ src: d.imagePath ?? (d.imageFileId ? `/api/files/${d.imageFileId}` : null), tint: d.tint, size: null, own: d.status !== "published" }} />
                <div className="min-w-0">
                  <h2 className="text-lg break-words">{d.status === "published" ? <Link href={`/designs/${d.slug}`} className="hover:underline">{d.title}</Link> : d.title}</h2>
                  <p className="mt-1.5"><Status tone={s.tone}>{s.say}</Status></p>
                  <p className="mt-1.5 max-w-prose text-sm">{s.more}</p>
                  {d.status !== "hidden" && <TakeDown id={d.id} listed={d.status === "published"} />}
                </div>
                <p className="col-start-2 text-sm text-ash sm:col-start-auto sm:text-right">{d.licence}<br />Sent {date(d.at)}{d.status === "published" && <><br />{d.printed ? `Printed ${count(d.printed, "time")}` : "Not printed yet"}</>}</p>
              </li>
            );
          })}
        </ul>
      ) : <Empty title="You have not listed a design" action={{ href: "/sell-designs", label: "List a design" }}>Put a model you drew on the site and people can have it printed near them.</Empty>}
    </>
  );
}
