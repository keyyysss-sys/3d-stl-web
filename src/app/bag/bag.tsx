"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { changeQuote, pay, toggleBag } from "@/app/actions/shop";
import { count, money } from "@/lib/format";
import type { QuoteView } from "@/server/quotes/view";
import { DemoTag, Docket, Notice, PageHead } from "@/ui/bits";
import { Form, FormMessage, Submit, TextField } from "@/ui/form";
import { SuburbField, suburbText } from "@/ui/suburb";

type Who = { name: string; email: string; line1: string; line2: string };

/** Several prints, one payment. Each keeps its own maker, so each shows its own delivery. */
export function Bag({ items, who, mode }: { items: QuoteView[]; who: Who; mode: "stripe" | "simulated" | "off" }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const ready = items.filter((i) => i.status === "priced" && i.price && !i.expired);
  const waiting = items.some((i) => ["analysing", "slicing"].includes(i.status));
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
  const ships = ready.some((i) => i.delivery === "ship");
  const to = ready.find((i) => i.destination)?.destination ?? null;
  const spread = new Set(ready.filter((i) => i.delivery === "ship" && i.destination).map((i) => suburbText(i.destination!))).size > 1;
  const items_ = ready.reduce((n, i) => n + i.price!.itemsCents, 0), post = ready.reduce((n, i) => n + i.price!.shippingCents, 0);
  return (
    <>
      <PageHead title="Your bag">{count(items.length, "print")}, saved in this browser{who.email ? " and your account" : ""}.</PageHead>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <ul className="border-t-2 border-ink">
          {items.map((i) => {
            const pic = i.origin.kind === "design" ? (i.origin.imagePath ?? (i.origin.imageFileId ? `/api/files/${i.origin.imageFileId}` : null)) : null;
            return (
              <li key={i.id} className="grid grid-cols-[5.5rem_1fr] gap-x-5 border-b border-line py-6 sm:grid-cols-[8rem_1fr_auto]" aria-busy={busy === i.id}>
                <Link href={`/quote/${i.id}`} aria-hidden tabIndex={-1} className="relative grid aspect-square place-items-center overflow-hidden rounded-picture bg-bed text-xs text-ash">{pic ? <Image src={pic} alt="" fill sizes="8rem" className="object-cover" /> : "Your file"}</Link>
                <div className="min-w-0">
                  <h2 className="text-lg"><Link href={`/quote/${i.id}`} className="hover:underline">{i.title}</Link></h2>
                  <p className="mt-1 text-sm">{i.materials.find((m) => m.id === i.materialId)?.name}{i.colour && `, ${i.colour.toLowerCase()}`}</p>
                  {i.printer && <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-ash">Printed by {i.printer.makerName}, {i.printer.suburb}{i.printer.isDemo && <DemoTag />}</p>}
                  {i.status !== "priced" && <p className="mt-1 text-sm font-bold">{["analysing", "slicing"].includes(i.status) ? "Working out the price" : "Needs your attention before you can order it"}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                    <label className="flex items-center gap-2">Quantity
                      <select className="input input-sm w-20" value={i.quantity} disabled={!!busy} onChange={(e) => act(i.id, () => changeQuote(i.id, { quantity: Number(e.target.value) }))}>{[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, i.quantity])].sort((a, b) => a - b).map((n) => <option key={n}>{n}</option>)}</select>
                    </label>
                    <Link href={`/quote/${i.id}`} className="link">Change options</Link>
                    <button type="button" className="link" disabled={!!busy} onClick={() => act(i.id, () => toggleBag(i.id, false))}>Remove<span className="sr-only"> {i.title}</span></button>
                  </div>
                </div>
                <div className="figures col-start-2 mt-2 sm:col-start-3 sm:mt-0 sm:text-right">{i.price && <><b className="text-lg">{money(i.price.itemsCents)}</b><span className="block text-sm text-ash">{i.price.shippingCents ? `${money(i.price.shippingCents)} delivery` : "Free collection"}</span></>}</div>
              </li>
            );
          })}
        </ul>
        <div className="sign sign-flush self-start px-5 py-6 sm:px-6 lg:sticky lg:top-5">
          {error && <Notice tone="problem" className="mb-4">{error}</Notice>}
          <Docket lines={[{ label: count(ready.length, "print"), cents: items_ }, { label: "Delivery", cents: post, note: ready.length > 1 ? "Added up per maker. Each posts their own." : undefined }]} totalCents={items_ + post} />
          {spread && <Notice className="mt-4">Your prints were priced for different suburbs. Paying posts them all to the address below, so check it first.</Notice>}
          {mode === "off" ? <Notice className="mt-5" title="Payments are not connected yet">This site cannot take orders until its card payments are set up. Your bag is saved.</Notice> : ready.length > 0 && !waiting && (
            <Form action={pay} quiet onError={() => router.refresh()} className="mt-6 grid gap-4">
              {ready.map((i) => <input key={i.id} type="hidden" name="quoteIds" value={i.id} />)}
              <input type="hidden" name="agreed" value={items_ + post} /><input type="hidden" name="ships" value={ships ? "1" : "0"} />
              <TextField label="Full name" name="name" autoComplete="name" defaultValue={who.name} />
              <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={who.email} hint="For your receipt and tracking. No account needed." />
              {ships && <><TextField label="Street address" name="line1" autoComplete="shipping address-line1" defaultValue={who.line1} /><TextField label="Unit or company" name="line2" autoComplete="shipping address-line2" defaultValue={who.line2} optional /><SuburbField label="Suburb" value={to} /></>}
              <TextField label="Phone" name="phone" type="tel" autoComplete="tel" optional />
              <div><Submit className="w-full" busy="Opening payment">{`Pay ${money(items_ + post)}`}</Submit><FormMessage /><p className="mt-3 text-sm text-ash">{mode === "simulated" ? "Test site. No card is asked for and no money moves." : "You pay on Stripe’s secure page. Each maker is paid after your print arrives."}</p></div>
            </Form>
          )}
        </div>
      </div>
    </>
  );
}
