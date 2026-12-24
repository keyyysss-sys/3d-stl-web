"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { changeQuote, pay, toggleBag } from "@/app/actions/shop";
import { count, day, dayRange, money } from "@/lib/format";
import type { QuoteView } from "@/server/quotes/view";
import { DemoTag, Docket, Notice, PageHead } from "@/ui/bits";
import { Form, FormMessage, RemindTick, Submit, TextField } from "@/ui/form";
import { SuburbField, suburbText } from "@/ui/suburb";
import { plain } from "@/ui/words";

type Who = { name: string; email: string; line1: string; line2: string };

type Parcel = { prints: QuoteView[]; timing: QuoteView["timing"] };

/** Several prints, one payment. What one maker posts together shares one delivery, so the bag is laid out by parcel. */
export function Bag({ parcels, stuck, payFor, who, mode, emails }: { parcels: Parcel[]; stuck: QuoteView[]; /** In the order the total was worked out. */ payFor: string[]; who: Who; mode: "stripe" | "simulated" | "off"; /** Emails really go out. */ emails: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const ready = parcels.flatMap((p) => p.prints);
  const waiting = stuck.some((i) => ["analysing", "slicing"].includes(i.status));
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => router.refresh(), 1500);
    return () => clearTimeout(t);
  });
  const act = async (id: string, fn: () => Promise<{ error?: string } | object>) => {
    setBusy(id);
    setError("");
    const r = await fn();
    setError(("error" in r && r.error) || "");
    setBusy("");
    router.refresh();
  };
  const posted = parcels.filter((p) => p.prints[0].delivery === "ship");
  const to = ready.find((i) => i.destination)?.destination ?? null;
  const spread = new Set(posted.flatMap((p) => p.prints).filter((i) => i.destination).map((i) => suburbText(i.destination!))).size > 1;
  const items = ready.reduce((n, i) => n + i.price!.itemsCents, 0), post = ready.reduce((n, i) => n + i.price!.shippingCents, 0);
  const row = (i: QuoteView) => {
    const pic = i.origin.kind === "design" ? (i.origin.imagePath ?? (i.origin.imageFileId ? `/api/files/${i.origin.imageFileId}` : null)) : null;
    return (
      <li key={i.id} className="grid grid-cols-[5.5rem_1fr] gap-x-5 border-b border-line py-6 last:border-0 sm:grid-cols-[8rem_1fr_auto]" aria-busy={busy === i.id}>
        <Link href={`/quote/${i.id}`} aria-hidden tabIndex={-1} className="relative grid aspect-square place-items-center overflow-hidden rounded-picture bg-bed text-xs text-ash">{pic ? <Image src={pic} alt="" fill sizes="8rem" className="object-cover" /> : "Your file"}</Link>
        <div className="min-w-0">
          <h2 className="text-lg"><Link href={`/quote/${i.id}`} className="hover:underline">{i.title}</Link></h2>
          <p className="mt-1 text-sm">{plain(i.materials.find((m) => m.id === i.materialId)?.name ?? "")}{i.colour && `, ${i.colour.toLowerCase()}`}</p>
          {i.status !== "priced" && <p className="mt-1 text-sm font-bold">{["analysing", "slicing"].includes(i.status) ? "Working out the price" : "Needs your attention before you can order it"}</p>}
          {i.expired && <p className="mt-1 text-sm font-bold">This price has expired. Open it to get a new one.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <label className="flex items-center gap-2">Quantity
              <select className="input input-sm w-20" value={i.quantity} disabled={!!busy} onChange={(e) => act(i.id, () => changeQuote(i.id, { quantity: Number(e.target.value) }))}>{[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, i.quantity])].sort((a, b) => a - b).map((n) => <option key={n}>{n}</option>)}</select>
            </label>
            <Link href={`/quote/${i.id}`} className="link">Change options</Link>
            <button type="button" className="link" disabled={!!busy} onClick={() => act(i.id, () => toggleBag(i.id, false))}>Remove<span className="sr-only"> {i.title}</span></button>
          </div>
        </div>
        <div className="figures col-start-2 mt-2 sm:col-start-3 sm:mt-0 sm:text-right">{i.price && !i.expired && <b className="text-lg">{money(i.price.itemsCents)}</b>}</div>
      </li>
    );
  };
  return (
    <>
      <PageHead title="Your bag">{count(ready.length + stuck.length, "print")}, saved in this browser{who.email ? " and your account" : ""}.</PageHead>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="grid content-start gap-9">
          {parcels.map(({ prints, timing }) => {
            const [i] = prints, by = i.printer, cents = prints.reduce((n, x) => n + x.price!.shippingCents, 0), ship = i.delivery === "ship";
            return (
              <section key={i.id} className="border-t-2 border-ink" aria-label={by ? `${ship ? "Posted" : "Collected"} from ${by.makerName}` : undefined}>
                <ul>{prints.map(row)}</ul>
                <div className="figures flex items-baseline justify-between gap-6 bg-road px-4 py-3 text-sm">
                  <span>{by && <>{ship ? (prints.length > 1 ? "Posted together by" : "Posted by") : "Collect from"} <b>{by.makerName}</b>, {by.suburb}{by.isDemo && <> <DemoTag /></>}</>}{timing?.arriveFrom && timing.arriveTo && <span className="block text-ash">{ship ? "Arriving" : "Ready"} {ship ? dayRange(timing.arriveFrom, timing.arriveTo) : day(timing.arriveTo)}</span>}</span>
                  <span className="text-right whitespace-nowrap"><b>{cents ? money(cents) : "Free"}</b><span className="block text-ash">{ship ? "delivery" : "collection"}</span></span>
                </div>
              </section>
            );
          })}
          {stuck.length > 0 && <section className="border-t-2 border-ink"><ul>{stuck.map(row)}</ul></section>}
        </div>
        <div className="sign sign-flush self-start px-5 py-6 sm:px-6 lg:sticky lg:top-5">
          {error && <Notice tone="problem" className="mb-4">{error}</Notice>}
          <Docket lines={[{ label: count(ready.length, "print"), cents: items }, { label: "Delivery", cents: post, note: ready.length > 1 && posted.length ? count(posted.length, "parcel") : undefined }]} totalCents={items + post} />
          {spread && <Notice className="mt-4">Your prints were priced for different suburbs. Paying posts them all to the address below, so check it first.</Notice>}
          {mode === "off" ? <Notice className="mt-5" title="Payments are not connected yet">This site cannot take orders until its card payments are set up. Your bag is saved.</Notice> : ready.length > 0 && !waiting && (
            <Form action={pay} quiet onError={() => router.refresh()} className="mt-6 grid gap-4">
              {payFor.map((id) => <input key={id} type="hidden" name="quoteIds" value={id} />)}
              <input type="hidden" name="agreed" value={items + post} /><input type="hidden" name="ships" value={posted.length ? "1" : "0"} />
              <TextField label="Full name" name="name" autoComplete="name" defaultValue={who.name} />
              <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={who.email} hint="For your receipt and tracking. No account needed." />
              {emails && <RemindTick />}
              {posted.length > 0 && <><TextField label="Street address" name="line1" autoComplete="shipping address-line1" defaultValue={who.line1} /><TextField label="Unit or company" name="line2" autoComplete="shipping address-line2" defaultValue={who.line2} optional /><SuburbField label="Suburb" value={to} /></>}
              <div><Submit className="w-full" busy="Opening payment">{`Pay ${money(items + post)}`}</Submit><FormMessage /><p className="mt-3 text-sm text-ash">{mode === "simulated" ? "Test site. No card is asked for and no money moves." : "You pay on Stripe’s secure page. Each maker is paid after your print arrives."}</p></div>
            </Form>
          )}
        </div>
      </div>
    </>
  );
}
