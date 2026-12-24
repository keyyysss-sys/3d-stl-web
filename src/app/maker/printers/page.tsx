import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { money, moneyShort, size } from "@/lib/format";
import { requireUser } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { makerForUser } from "@/server/orders/core";
import { modelChoices } from "@/server/orders/maker-view";
import { printersOf } from "@/server/people/makers";
import { worked } from "@/server/public";
import { Notice, Status, Swatch } from "@/ui/bits";
import { BuildSpace } from "@/ui/build-space";
import { one } from "@/ui/searched";
import { Seen } from "@/ui/seen";
import { PrinterSwitch } from "../controls";
import { PrinterForm } from "./printer-form";

export const metadata: Metadata = { title: "Printers" };

export default function Page(p: PageProps<"/maker/printers">) {
  return <Suspense fallback={<div className="hold mt-10 h-[60vh]" />}><Printers {...p} /></Suspense>;
}

async function Printers({ searchParams }: PageProps<"/maker/printers">) {
  const q = await searchParams, m = await makerForUser(db, (await requireUser("/maker/printers")).userId);
  if (!m) redirect("/sell");
  const [list, models, jobs] = await Promise.all([printersOf([m.id], false), modelChoices(), worked()]);
  const edit = list.find((p) => p.id === one(q.edit)), adding = !!one(q.add) || !list.length;
  if (edit || adding) return (
    <>
      <p className="pt-8 text-sm"><Link className="link" href="/maker/printers">All your printers</Link></p>
      <h1 className="mt-2 mb-8 text-2xl">{edit ? edit.nickname : "Add a printer"}</h1>
      <PrinterForm key={edit?.id ?? "new"} models={models} examples={jobs} feeBps={env().PLATFORM_FEE_BPS} printer={edit && { id: edit.id, modelId: edit.modelId, nickname: edit.nickname, nozzleHardened: edit.nozzleHardened, hasEnclosure: edit.hasEnclosure, hasFiltration: edit.hasFiltration, limitations: edit.limitations, hourlyRateCents: edit.hourlyRateCents, setupFeeCents: edit.setupFeeCents, minimumJobCents: edit.minimumJobCents, materials: edit.materials.map(({ materialId, pricePerKgCents, inStock, colours }) => ({ materialId, pricePerKgCents, inStock, colours })) }} />
    </>
  );
  return (
    <>
      <Seen path="/maker/printers" />
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pt-9"><h1 className="text-2xl">Your printers</h1><Link href="/maker/printers?add=1" className="btn btn-sm btn-plain">Add a printer</Link></div>
      {one(q.added) && <Notice className="mt-6">Printer added. We check each new one by hand before customers see it.</Notice>}
      <ul className="mt-7">
        {list.map((p) => (
          <li key={p.id} className="grid items-start gap-x-10 gap-y-5 border-t-2 border-ink py-7 md:grid-cols-[11rem_minmax(0,1fr)_auto]">
            <BuildSpace fit size={[p.model.usableX, p.model.usableY, p.model.usableZ]} className="hidden max-w-44 md:block" />
            <div>
              <h2 className="flex flex-wrap items-center gap-x-3 text-xl">{p.nickname}{p.verification === "pending" ? <Status>Being checked</Status> : p.verification === "rejected" ? <Status tone="problem">Not approved</Status> : p.status === "paused" ? <Status tone="off">Paused</Status> : <Status tone="on">Taking work</Status>}</h2>
              {p.verification === "rejected" && <p className="mt-2 max-w-prose text-sm">We emailed you why. Change its details and save, and we will look again.</p>}
              <p className="mt-1">{p.model.manufacturer} {p.model.model}, up to {size(p.model.usableX, p.model.usableY, p.model.usableZ)}</p>
              <ul className="mt-4 grid gap-1.5 text-sm">
                {p.materials.map((x) => <li key={x.materialId} className="flex flex-wrap items-center gap-x-3 gap-y-1"><b className="min-w-32">{x.name}</b><span className="figures">{moneyShort(x.pricePerKgCents)} a kilo</span>{x.inStock ? <span className="flex gap-1">{x.colours.map((c) => <span key={c.name} title={c.name}><Swatch hex={c.hex} /><span className="sr-only">{c.name}</span></span>)}</span> : <span className="font-bold text-stop">Out of stock</span>}</li>)}
              </ul>
              <p className="figures mt-4 text-sm text-ash">{money(p.hourlyRateCents)} an hour, {money(p.setupFeeCents)} set-up{p.minimumJobCents > 0 && `, smallest job ${money(p.minimumJobCents)}`}</p>
            </div>
            <div className="grid justify-items-start gap-2 md:justify-items-end"><Link href={`/maker/printers?edit=${p.id}`} className="btn btn-sm btn-plain">Edit materials and prices</Link><PrinterSwitch id={p.id} name={p.nickname} status={p.status} /></div>
          </li>
        ))}
      </ul>
      <p className="border-t-2 border-ink pt-5 text-sm text-ash">Pausing a printer sends any job you have not accepted yet to another maker. Jobs you have accepted stay with you.</p>
    </>
  );
}
