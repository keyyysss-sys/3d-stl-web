"use client";

import { Agree } from "@/ui/agree";
import Link from "@/ui/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState, useTransition } from "react";
import { changeQuote, pay, toggleBag } from "@/app/actions/shop";
import { cx } from "@/lib/cx";
import { count, day, dayRange, money } from "@/lib/format";
import type { BagParcel, BagPrint } from "@/server/bag";
import { DemoTag, Docket, Notice, PageHead } from "@/ui/bits";
import { pictureOf } from "@/ui/design-card";
import { Form, FormMessage, Problem, RemindTick, Submit, TextField } from "@/ui/form";
import { KeepFresh } from "@/ui/keep-fresh";
import { NameStrip } from "@/ui/name-tag";
import { Tile } from "@/ui/look";
import { reach } from "@/ui/reach";
import { SuburbField, suburbText } from "@/ui/suburb";
import { plain } from "@/ui/words";

type Who = { name: string; email: string; line1: string; line2: string };

/** Several prints, one payment. What one maker posts together shares one delivery, so the bag is laid out by parcel. */
export function Bag({ parcels, stuck, payFor, who, mode, emails, signedIn }: { parcels: BagParcel[]; stuck: BagPrint[]; /** In the order the total was worked out. */ payFor: string[]; who: Who; mode: "stripe" | "simulated" | "off"; /** Emails really go out. */ emails: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  // Shown as soon as it is pressed, with 0 for a print taken out. The prices stay as they were, in grey, until the server has answered.
  const [wish, show] = useOptimistic<{ id: string; quantity: number } | null>(null);
  const [error, setError] = useState<{ id: string; says: string } | null>(null);
  const ready = parcels.flatMap((p) => p.prints);
  const waiting = stuck.some((i) => ["analysing", "slicing"].includes(i.status)), fixable = stuck.filter((i) => i.over !== "gone");
  const change = (id: string, quantity: number) => {
    setError(null);
    start(async () => {
      show({ id, quantity });
      const r: { error?: string; lost?: boolean } = await reach<object>(() => (quantity ? changeQuote(id, { quantity }) : toggleBag(id, false)));
      startTransition(() => {
        if (r.error) setError({ id, says: r.error });
        if (!r.lost) router.refresh();
      });
    });
  };
  const here = (i: BagPrint) => !(wish?.id === i.id && !wish.quantity), old = busy && "opacity-50";
  const posted = parcels.filter((p) => p.prints[0].delivery === "ship");
  const to = ready.find((i) => i.destination)?.destination ?? null;
  const spread = new Set(posted.flatMap((p) => p.prints).filter((i) => i.destination).map((i) => suburbText(i.destination!))).size > 1;
  // Somebody who has ordered before finds everything filled in. Anybody else sees the total first, and is asked who they are when they are ready to pay.
  const [paying, setPaying] = useState(!!who.name && !!who.email && (!posted.length || !!who.line1));
  const items = ready.reduce((n, i) => n + i.price!.itemsCents, 0), post = ready.reduce((n, i) => n + i.price!.shippingCents, 0);
  const row = (i: BagPrint) => {
    const pic = i.origin.kind === "design" ? pictureOf(i.origin) : null, gone = i.over === "gone";
    return (
      <li key={i.id} className="grid grid-cols-[5.5rem_1fr] gap-x-5 border-b border-line py-6 last:border-0 sm:grid-cols-[8rem_1fr_auto]" aria-busy={wish?.id === i.id}>
        <Link href={`/quote/${i.id}`} aria-hidden tabIndex={-1} className="self-start"><Tile look={{ src: pic, tint: null, size: i.part?.size ?? null }} /></Link>
        <div className="min-w-0">
          <h2 className="text-lg"><Link href={`/quote/${i.id}`} className="hover:underline">{i.title}</Link></h2>
          <p className="mt-1 text-sm">{plain(i.materials.find((m) => m.id === i.materialId)?.name ?? "")}{i.colour && `, ${i.colour.toLowerCase()}`}</p>
          {!gone && i.status !== "priced" && <p className="mt-1 text-sm font-bold">{["analysing", "slicing"].includes(i.status) ? "Working out the price" : "Needs your attention before you can order it"}</p>}
          {i.lost && !i.over && <p className="mt-1 text-sm font-bold">{i.lost} is not taking orders right now. Open it to choose again.</p>}
          {i.over && <p className="mt-1 text-sm font-bold">{gone ? "This design is no longer listed, so it cannot be ordered." : "This price has expired. Open it to get a new one."}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            {!gone && <><label className="flex items-center gap-2">Quantity
              <select className="input input-sm w-20" value={wish?.id === i.id ? wish.quantity : i.quantity} disabled={busy} onChange={(e) => change(i.id, Number(e.target.value))}>{[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, i.quantity])].sort((a, b) => a - b).map((n) => <option key={n}>{n}</option>)}</select>
            </label>
            <Link href={`/quote/${i.id}`} className="link">Change options</Link></>}
            <button type="button" className="link" disabled={busy} onClick={() => change(i.id, 0)}>Remove<span className="sr-only"> {i.title}</span></button>
          </div>
        </div>
        <div className={cx("figures col-start-2 mt-2 sm:col-start-3 sm:mt-0 sm:text-right", wish?.id === i.id && old)}>{i.price && !i.over && !i.lost && <b className="text-lg">{money(i.price.itemsCents)}</b>}</div>
        {error?.id === i.id && <Problem className="col-span-full mt-4">{error.says}</Problem>}
      </li>
    );
  };
  return (
    <>
      {waiting && <KeepFresh seconds={1.5} />}
      <PageHead title="Your bag">{count([...ready, ...stuck].filter(here).length, "print")}, saved in {signedIn ? "your account" : "this browser"}.</PageHead>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="grid content-start gap-9">
          {parcels.filter((p) => p.prints.some(here)).map(({ prints, timing }) => {
            const [i] = prints, by = i.printer, cents = prints.reduce((n, x) => n + x.price!.shippingCents, 0), ship = i.delivery === "ship";
            return (
              <section key={i.id} className="border-t-2 border-ink" aria-label={by ? `${ship ? "Posted" : "Collected"} from ${by.makerName}` : undefined}>
                <ul>{prints.filter(here).map(row)}</ul>
                <div className="figures flex items-center justify-between gap-6 border-t border-line py-4 text-sm">
                  <span>{by && <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">{ship ? (prints.length > 1 ? "Printed and posted together by" : "Printed and posted by") : "Printed by, and collected from,"} <NameStrip name={by.makerName} mat={by.mat} className="text-lg" /> in {by.suburb} {by.isDemo && <DemoTag />}</span>}{timing?.arriveFrom && timing.arriveTo && <span className="mt-1 block text-ash">{ship ? "Arriving" : "Ready"} {ship ? dayRange(timing.arriveFrom, timing.arriveTo) : day(timing.arriveTo)}</span>}</span>
                  <span className={cx("text-right whitespace-nowrap", old)}><b>{cents ? money(cents) : "Free"}</b><span className="block text-ash">{ship ? "delivery" : "collection"}</span></span>
                </div>
              </section>
            );
          })}
          {stuck.some(here) && <section className="border-t-2 border-ink"><ul>{stuck.filter(here).map(row)}</ul></section>}
        </div>
        <div className="sheet sheet-flush self-start px-5 py-6 sm:px-6 lg:sticky lg:top-5">
          {ready.length > 0 ? <div className={cx("transition-opacity", old)} aria-busy={busy}><Docket lines={[{ label: count(ready.length, "print"), cents: items, note: stuck.length && !waiting ? `${count(stuck.length, "print")} not included` : undefined }, { label: "Delivery", cents: post, note: ready.length > 1 && posted.length ? count(posted.length, "parcel") : undefined }]} totalCents={items + post} /></div>
            : waiting ? <><h2 className="text-xl">Working out the price</h2><p className="mt-2 text-sm text-ash">This usually takes a few seconds.</p></>
            : <>
              <h2 className="text-xl">Nothing to pay for yet</h2>
              <p className="mt-2 mb-5 text-sm text-ash">{fixable.length ? `${fixable.length === 1 ? "One print needs" : `${fixable.length} prints need`} a choice from you first. Open ${fixable.length === 1 ? "it" : "each one"} to see what to do.` : stuck.length === 1 ? "That design is not listed any more. You can remove it." : "Those designs are not listed any more. You can remove them."}</p>
              {fixable.length ? <Link className="btn btn-go w-full" href={`/quote/${fixable[0].id}`}>Open {fixable[0].title}</Link> : <Link className="btn btn-go w-full" href="/designs">Explore designs</Link>}
            </>}
          {spread && <Notice className="mt-4">Your prints were priced for different suburbs. Paying posts them all to the address below, so check it first.</Notice>}
          {!ready.length ? null : mode === "off" ? <Notice className="mt-5" title="You cannot order yet">We are not taking orders and payments yet. Your bag is saved.</Notice> : !waiting && (!paying ? <button type="button" className="btn btn-go mt-6 w-full" disabled={busy} onClick={() => setPaying(true)}>Check out</button> : (
            <Form action={pay} quiet onError={(s) => { if (!s.lost) router.refresh(); }} className="mt-6 grid gap-4">
              {payFor.map((id) => <input key={id} type="hidden" name="quoteIds" value={id} />)}
              <input type="hidden" name="agreed" value={items + post} /><input type="hidden" name="ships" value={posted.length ? "1" : "0"} />
              <TextField label="Full name" name="name" autoComplete="name" defaultValue={who.name} autoFocus={!who.name} />
              <TextField label="Email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={who.email} hint="For your receipt and tracking. No account needed." />
              {emails && <RemindTick />}
              {posted.length > 0 && <><TextField label="Street address" name="line1" autoComplete="shipping address-line1" defaultValue={who.line1} /><TextField label="Unit or company" name="line2" autoComplete="shipping address-line2" defaultValue={who.line2} optional /><SuburbField label="Suburb" value={to} /></>}
              <div><Submit className="w-full" busy="Opening payment" disabled={busy}>{`Pay ${money(items + post)}`}</Submit><FormMessage /><p className="mt-3 text-sm text-ash">{mode === "simulated" ? "Test site. No card is asked for and no money moves." : "You pay on Stripe’s secure page. Each maker is paid after your print arrives."}</p><Agree by="paying" also="you are 18 or older" refunds /></div>
            </Form>
          ))}
        </div>
      </div>
    </>
  );
}
