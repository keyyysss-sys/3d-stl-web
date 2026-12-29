"use client";

import Image from "next/image";
import { Agree } from "@/ui/agree";
import Link from "@/ui/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { askMakers, changeQuote, pay, takeHandQuote, tellMePrice, toggleBag, type Change } from "@/app/actions/shop";
import { ALIKE, apart } from "@/lib/colour";
import { cx } from "@/lib/cx";
import { matStyle } from "@/lib/mats";
import { count, day, dayLong, dayMonth, dayRange, duration, grams, km, mm, money, size } from "@/lib/format";
import { POLICY } from "@/config";
import type { PrinterCard, QuoteView } from "@/server/quotes/view";
import { DemoTag, Docket, Notice, Rating, Specs, Swatch, Working, type PriceLine } from "@/ui/bits";
import { pictureOf } from "@/ui/design-card";
import { Form, FormMessage, Problem, RemindTick, Submit, TextArea, TextField } from "@/ui/form";
import { Into, NameStrip } from "@/ui/name-tag";
import { pause } from "@/ui/pause";
import { reach } from "@/ui/reach";
import { SuburbField, suburbText, type Suburb } from "@/ui/suburb";
import { Viewer } from "@/ui/viewer";
import { WayBack } from "@/ui/way-back";

type Who = { name: string; email: string; line1: string; line2: string; suburb: Suburb | null };
/** How many files are read or sliced before theirs. */
type Line = { ahead: number; minutes: number | null };
type Props = { /** The maker whose page they came from. */ asked: { name: string; slug: string } | null; first: QuoteView; who: Who; mode: "stripe" | "simulated" | "off"; /** Whether this site sends email. */ emails: boolean; place: Suburb | null; /** For somebody without an account: a link that opens this price anywhere. */ link: string | null };

const STRENGTH = [["display", "For show", "Lightest and cheapest"], ["everyday", "Everyday", "Fine for normal handling"], ["strong", "Strong", "Thicker walls, more plastic inside"]] as const;
const DETAIL = [["fast", "Quick", "Layers show more"], ["standard", "Standard", "A good balance"], ["fine", "Fine", "Smoother, takes longer"]] as const;

const READ_AS = [["mm", "Millimetres", 1], ["cm", "Centimetres", 10], ["in", "Inches", 25.4], ["m", "Metres", 1000]] as const;

/** An STL holds bare numbers, so a part drawn in inches arrives 25 times too small. Showing the size each way makes the right one easy to spot. */
function Units({ part, unit, change }: { part: NonNullable<QuoteView["part"]>; unit: string; change: (c: Change) => void }) {
  const now = READ_AS.find(([u]) => u === unit)!, tiny = part.issues.some((i) => i.code === "tiny");
  const ways = READ_AS.map(([u, label, per]) => ({ u, label, size: part.size.map((n) => (n / now[2]) * per) as [number, number, number] })).filter((w) => Math.max(...w.size) <= 3000);
  return (
    <details className={cx("mt-3 text-sm", tiny && "border-l-[6px] border-ink bg-desk py-3 pr-4 pl-4")} open={tiny || undefined}>
      <summary className="link w-fit cursor-pointer font-bold">{tiny ? `Is this really ${mm(Math.max(...part.size))} mm long?` : "Is the size wrong?"}</summary>
      <fieldset className="mt-2">
        <legend className="mb-3 max-w-prose">This kind of file does not say which unit it was drawn in. We read it as {now[1].toLowerCase()}. Pick the size that looks right.</legend>
        <div className="grid gap-2 sm:grid-cols-2">{ways.map((w) => <Pick key={w.u} name="units" on={w.u === unit} set={() => change({ units: w.u })} label={w.label} note={size(...w.size)} />)}</div>
      </fieldset>
    </details>
  );
}

/** Set when a file that does not state its unit comes out tiny. Far more often it was drawn in inches than the part is that small. */
const speckOf = (part: QuoteView["part"]) => (part?.unit && part.issues.some((i) => i.code === "tiny") ? mm(Math.max(...part.size)) : null);

/** Everything about one print on one screen: what, by whom, where to, how much, and pay. */
export function Desk({ first, asked: wanted, who, mode, emails, place, link }: Props) {
  const [view, setView] = useState(first);
  // What was pressed shows as chosen straight away. The price follows when the server has answered.
  const [wish, setWish] = useState<Change>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A change went out and no answer came back, so this page may show something else than what we have. Nobody pays until it has caught up.
  const [unsure, setUnsure] = useState(false);
  const [tick, setTick] = useState(0);
  /** How often this page has asked since anything changed. */
  const [line, setLine] = useState<Line | null>(null);
  const asks = useRef(0);
  const seq = useRef(0);
  const docket = useRef<HTMLDivElement>(null);

  const change = async (c: Change) => {
    const mine = ++seq.current;
    setBusy(true);
    setError("");
    setWish((w) => ({ ...w, ...c }));
    asks.current = 0;
    const r = await reach(() => changeQuote(view.id, c));
    if (mine !== seq.current) return;
    setBusy(false);
    setWish({});
    setUnsure("lost" in r);
    if ("error" in r) setError(r.error);
    else setView(r.view);
  };
  const look = async () => {
    const mine = seq.current;
    const r = await fetch(`/api/quotes/${view.id}`).catch(() => null);
    const got = r?.ok ? ((await r.json().catch(() => null)) as QuoteView | { line: Line } | null) : null, next = got && !("line" in got) ? got : null;
    asks.current++;
    if (got && mine === seq.current) setLine("line" in got ? got.line : null);
    if (next && mine === seq.current) { if (next.status !== view.status) asks.current = 0; setView(next); setUnsure(false); }
    setTick((n) => n + 1);
  };
  const latest = useRef(look);
  useEffect(() => { latest.current = look; });

  const waiting = view.status === "analysing" || view.status === "slicing";
  const comparing = view.others.some((o) => !o.offer);
  const asked = view.status === "manual_requested" && !view.over;
  useEffect(() => {
    if (busy || !(unsure || waiting || comparing || asked)) return;
    // Quick while the answer is about to come. When it takes long there is a queue, and everybody in it asking all the time only makes it slower.
    const t = setTimeout(() => latest.current(), pause(waiting ? (line ? 5000 : 900) : unsure || comparing ? 2500 : 20_000, asks.current));
    return () => clearTimeout(t);
  }, [tick, busy, unsure, waiting, line, comparing, asked, view]);

  const picked = {
    material: wish.materialId ?? view.materialId, colour: wish.materialId ? null : (wish.colour ?? view.colour), strength: wish.strength ?? view.strength, quality: wish.quality ?? view.quality,
    quantity: wish.quantity ?? view.quantity, supports: wish.supports ?? view.supports,
  };
  const byHand = view.basis === "manual" || view.hand.length > 0 || !!view.asking?.looking;
  const hex = view.colours.find((c) => c.name === picked.colour)?.hex ?? "#ffc800";
  const ready = view.status === "priced" && !!view.price && !view.lost;
  const goods = view.materials.filter((m) => m.makers > 0 || m.id === view.materialId);
  const missing = view.materials.filter((m) => !goods.includes(m));
  const shown = view.origin.kind === "design" ? view.origin.shownColour : null, picture = view.origin.kind === "design" ? pictureOf(view.origin) : null;
  const name = view.title.replace(/\.(stl|3mf|obj|step|stp)$/i, "");

  return (
    <div className="wrap pt-6 pb-32 lg:pb-20">
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_27rem] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0">
          <h1 className="text-2xl break-words">{name}</h1>
          <p className="figures mt-1.5 text-sm text-ash">
            {view.part ? <>{size(...view.part.size)}{view.part.pieces > 1 && `, ${view.part.pieces} pieces`}</> : view.status === "analysing" ? "Measuring your part" : "Not measured"}
            {view.origin.kind === "design" && <>. Design by {view.origin.creator}{view.origin.slug && <>, <Link className="link" href={`/designs/${view.origin.slug}`}>see the listing</Link></>}</>}
            {view.origin.kind === "project" && <>. From your design project <Link className="link" href={`/requests/${view.origin.code}`}>{view.origin.code}</Link></>}
          </p>
          {!view.part?.meshId && view.status !== "analysing" ? picture && (
            <figure className="mt-4">
              <div className="relative aspect-[4/3] overflow-hidden rounded-picture bg-bed sm:aspect-[16/10]"><Image src={picture} alt={name} fill priority sizes="(min-width: 66rem) 60vw, 100vw" className="object-cover" /></div>
              <figcaption className="mt-2 text-sm text-ash">Their own picture. They let us print this design but do not share the 3D file.</figcaption>
            </figure>
          ) : <Viewer className="mt-4 aspect-[4/3] rounded-picture sm:aspect-[16/10]" meshId={view.part?.meshId ?? null} size={view.part?.size ?? [1, 1, 1]} bed={view.printer?.usable ?? null} colour={hex} slicing={view.status === "slicing"} label={`3D view of ${name}. Drag or use the arrow keys to turn it.`} />}
          {wanted && ready && view.printer && view.printer.makerSlug !== wanted.slug && !view.pinned && <Notice className="mt-3">{wanted.name} cannot make this one, because of its size, the material or the delivery. We chose the nearest maker who can.</Notice>}
          {view.part?.unit && !view.over && view.status !== "ordered" && <Units part={view.part} unit={view.part.unit} change={change} />}
          {!view.over && view.part?.issues.filter((i) => !(i.code === "tiny" && view.part?.unit) && !(view.status === "needs_manual" && i.message === view.problem)).map((i) => <Notice key={i.message} className="mt-3" tone={i.severity === "blocking" && !byHand && !view.asking ? "problem" : "note"}>{i.message}</Notice>)}
        </div>
        {/* One panel, placed by the grid: beside everything on a wide screen, under the picture on a phone. */}
        <div ref={docket} className="scroll-mt-4 lg:col-start-2 lg:row-span-2 lg:row-start-1"><div className="lg:sticky lg:top-5"><Panel {...{ view, line, wish, busy, unsure, error, ready, waiting, who, mode, emails, place, link, change, look }} /></div></div>
        <div className="min-w-0 lg:col-start-1">
          {!view.over && view.part && (
            <div className="mt-2 grid gap-10">
              {byHand && <Notice title="Priced by a person">{view.hand.length ? "The price is for exactly what is set here." : "Makers are looking at exactly what is set here."} If you change anything except the colour, they have to be asked again.</Notice>}
              <Group title="Material">
                <div className="grid gap-2 sm:grid-cols-2">
                  {goods.map((m) => <Pick key={m.id} name="material" on={m.id === picked.material} set={() => change({ materialId: m.id })} label={m.name} note={m.id === picked.material ? `${m.goodFor} ${m.watchOut}` : m.goodFor} off={!m.makers} />)}
                </div>
                {missing.length > 0 && (
                  <details className="mt-3 text-sm"><summary className="link w-fit cursor-pointer text-ash">{count(missing.length, "material")} not available for this part</summary>
                    <ul className="mt-2 grid gap-1.5">{missing.map((m) => <li key={m.id}><b>{m.name}.</b> {m.why}</li>)}</ul>
                  </details>
                )}
              </Group>
              {view.colours.length > 0 && (
                <Group title="Colour" note={<>{view.printer && `What ${view.printer.makerName} has on the shelf.`}{shown && apart(shown, hex) > ALIKE && <b className="text-ink"> The picture shows another colour. Yours will be {picked.colour?.toLowerCase()}.</b>}</>}>
                  <div className="flex flex-wrap gap-2">{view.colours.map((c) => (
                    <label key={c.name} className="choice cursor-pointer items-center gap-2.5 py-2 pr-4 pl-2.5 text-sm">
                      <input type="radio" name="colour" className="sr-only" checked={c.name === picked.colour} onChange={() => change({ colour: c.name })} /><Swatch hex={c.hex} className="size-7" />{c.name}
                    </label>
                  ))}</div>
                </Group>
              )}
              <div className="grid gap-10 md:grid-cols-2">
                <Group title="Strength"><div className="grid gap-2">{STRENGTH.map(([v, l, n]) => <Pick key={v} name="strength" on={picked.strength === v} set={() => change({ strength: v })} label={l} note={n} />)}</div></Group>
                <Group title="Surface"><div className="grid gap-2">{DETAIL.map(([v, l, n]) => <Pick key={v} name="quality" on={picked.quality === v} set={() => change({ quality: v })} label={l} note={n} />)}</div></Group>
              </div>
              <div className="grid items-start gap-10 md:grid-cols-2">
                <Group title="How many"><Quantity value={picked.quantity} set={(quantity) => change({ quantity })} /></Group>
                <Group title="Supports">
                  <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="tick" checked={picked.supports} onChange={(e) => change({ supports: e.target.checked })} /><span className="pt-0.5 text-sm">Hold up overhanging parts while printing<span className="block text-ash">Only added where they are needed. The maker removes them.</span></span></label>
                </Group>
              </div>
              {view.basis !== "manual" && <Printers {...{ view, change, busy }} />}
              {view.slicer && <Workings view={view} />}
            </div>
          )}
        </div>
      </div>
      <Bar view={view} ready={ready} waiting={waiting || busy} target={docket} />
      <p className="sr-only" role="status">{ready && !busy ? `Total ${money(view.price!.totalCents)}` : waiting ? "Working out your price" : ""}</p>
    </div>
  );
}

function Group({ title, lead, note, children }: { title: string; lead?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return <fieldset className="min-w-0"><legend className="mb-3 text-lg font-extrabold tracking-tight">{title}</legend>{lead && <p className="-mt-2 mb-4 max-w-xl text-sm text-ash">{lead}</p>}{children}{note && <p className="mt-3 text-sm text-ash">{note}</p>}</fieldset>;
}
function Pick({ name, on, set, label, note, off }: { name: string; on: boolean; set: () => void; label: string; note: string; off?: boolean }) {
  return <label className="choice cursor-pointer items-start gap-3 px-4 py-3 text-sm"><input type="radio" name={name} className="tick" checked={on} disabled={off && !on} onChange={set} /><span className="pt-0.5"><b>{label}</b><span className="block text-ash">{note}</span></span></label>;
}
function Quantity({ value, set }: { value: number; set: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setText(String(value)); }
  const go = (n: number) => { const v = Math.min(500, Math.max(1, Math.round(n) || 1)); setText(String(v)); if (v !== value) set(v); };
  return (
    <div className="flex w-fit items-stretch gap-2">
      <button type="button" className="btn btn-plain w-13 px-0 text-xl" aria-label="One fewer" disabled={value <= 1} onClick={() => go(value - 1)}>−</button>
      <input aria-label="How many" inputMode="numeric" className="input w-20 text-center" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 3))} onBlur={() => go(Number(text))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go(Number(text)); } }} />
      <button type="button" className="btn btn-plain w-13 px-0 text-xl" aria-label="One more" disabled={value >= 500} onClick={() => go(value + 1)}>+</button>
    </div>
  );
}

/** "Brunswick, 3 km away", or the state while we do not know where they are. */
const where = (p: { suburb: string; state: string; distanceKm?: number | null }) => `${p.suburb}${p.distanceKm == null ? ` ${p.state}` : `, ${km(p.distanceKm).toLowerCase()} away`}`;

function Printers({ view, change, busy }: { view: QuoteView; change: (c: Change) => void; busy: boolean }) {
  const [all, setAll] = useState(false);
  const rows = [...(view.printer ? [view.printer] : []), ...view.others];
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 4);
  // A price stands for days. Meanwhile somebody nearer may be taking work again.
  const from = view.printer?.distanceKm, nearer = from == null ? undefined : view.others.find((p) => p.distanceKm != null && p.distanceKm < from && p.makerSlug !== view.printer!.makerSlug);
  return (
    <Group title="Who prints it" lead={<>{view.pinned ? "" : nearer ? `When we worked out this price, ${view.printer!.makerName} was the nearest maker who could do it. ${nearer.makerName} is nearer and can do it now. ` : "We chose the nearest maker who can do this job. "}Every price here includes delivery and comes from its own slicer run on that printer.{view.pinned && <> <button type="button" className="link" onClick={() => change({ printerId: null })}>Go back to the nearest</button></>}</>}>
      <ul className="border-t-[3px] border-ink">
        {shown.map((p, i) => {
          const on = p.printerId === view.printer?.printerId, again = shown.slice(0, i).some((x) => x.makerSlug === p.makerSlug);
          return (
            <li key={p.printerId} className={cx("grid grid-cols-[1fr_auto] items-center gap-x-5 gap-y-1 border-b-[1.5px] border-ink py-4", on && "bg-desk px-4")}>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><NameStrip name={p.makerName} mat={p.mat} href={`/printers/${p.makerSlug}`} />{" "}<b className="figures">{where(p)}</b></p>
                <p className="mt-1.5 text-sm">{again ? "On another of their printers" : <Into ids={p.into} />} {p.isDemo && <DemoTag />}</p>
                <p className="mt-0.5 text-sm text-ash">{p.model}. <Rating sum={p.ratingSum} count={p.ratingCount} />{p.offer?.arriveTo && `. ${view.delivery === "collect" ? "Ready" : "Arrives"} by ${dayLong(p.offer.arriveTo)}`}</p>
                {p.offer && <p className="figures mt-0.5 text-sm text-ash">{duration(p.offer.printSeconds)} to print{view.delivery === "ship" && <>, posted by {day(p.offer.dispatchBy)}. {p.offer.shippingCents ? `${money(p.offer.shippingCents)} of the price is delivery` : "Delivery is included"}</>}.</p>}
                {p.limitations && <p className="mt-0.5 text-sm text-ash">{p.limitations}</p>}
              </div>
              <div className="text-right">
                <p className="figures text-lg font-bold">{p.offer ? money(p.offer.totalCents) : <span className="text-sm font-normal text-ash">Pricing</span>}</p>
                {on ? <p className="mt-1 text-sm font-bold">Chosen</p> : <button type="button" className="btn btn-sm btn-plain mt-1.5" aria-label={`Choose ${p.makerName}, ${p.model}`} disabled={busy} onClick={() => change({ printerId: p.printerId })}>Choose</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > shown.length && <button type="button" className="btn-quiet mt-2 text-sm" onClick={() => setAll(true)}>Show {rows.length - shown.length} more</button>}
    </Group>
  );
}

function Workings({ view }: { view: QuoteView }) {
  const s = view.slicer!, p = view.price;
  return (
    <details className="border-t border-line pt-5">
      <summary className="link w-fit cursor-pointer font-bold">How this price was worked out</summary>
      <div className="mt-3 max-w-xl">
        <p className="text-sm">Your part was prepared by OrcaSlicer {s.version} with the settings below. We keep these with your order, so the price can always be traced.</p>
        <Specs className="mt-3" rows={[["Printer profile", s.machine], ["Print profile", s.process], ["Material profile", s.filament], ["Layers", s.layers.toLocaleString("en-AU")], ...(p ? [["Print time, all copies", duration(p.printSeconds)] as [string, string], ["Material, all copies", grams(p.grams)] as [string, string]] : [])]} />
      </div>
    </details>
  );
}

/* ---- the price, the delivery and the payment ------------------------------------------------ */

type PanelProps = { view: QuoteView; line: Line | null; wish: Change; busy: boolean; unsure: boolean; error: string; ready: boolean; waiting: boolean; who: Who; mode: Props["mode"]; emails: boolean; place: Suburb | null; link: string | null; change: (c: Change) => void; look: () => void };

/** For the rare hour when everybody uploads at once. Waiting is easier when somebody says how long. */
const InLine = ({ ahead, minutes }: Line) => <p className="figures mt-4 text-sm">{ahead < 5000 ? count(ahead, "file is", "files are") : "Thousands of files are"} in front of yours{minutes ? <>, so it takes about <b>{minutes < 90 ? count(minutes, "minute") : `${Math.round(minutes / 60)} hours`}</b></> : ""}. You can close this page. The price will be here when you come back to it.</p>;
function Panel({ view, line, wish, busy, unsure, error, ready, waiting, who, mode, emails, place, link, change, look }: PanelProps) {
  const p = view.price, t = view.timing, speck = speckOf(view.part), byHand = ["needs_manual", "manual_requested"].includes(view.status);
  const [sure, setSure] = useState(false);
  const lines: PriceLine[] = p ? [
    ...(view.basis === "manual" ? [{ label: "Printing, priced by the maker", cents: p.itemsCents }] : [
      { label: "Material", cents: p.materialCents, zero: "Under 1c", note: `${grams(p.grams)} of ${view.materials.find((m) => m.id === view.materialId)?.name}` },
      { label: "Printing", cents: p.machineCents, zero: "Under 1c", note: `${duration(p.printSeconds)}${view.quantity > 1 ? ` for ${view.quantity}` : ""} on a ${view.printer?.model ?? "printer"}` },
      ...(p.setupCents ? [{ label: "Setting up", cents: p.setupCents }] : []),
      ...(p.minimumTopUpCents ? [{ label: "Small order top-up", cents: p.minimumTopUpCents, note: "Brings the job up to this maker’s minimum" }] : []),
    ]),
    { label: view.delivery === "collect" ? "Collection" : "Delivery", cents: p.shippingCents, note: p.shippingLabel },
  ] : [];
  return (
    <div className="sheet sheet-flush px-5 py-6 sm:px-6" style={matStyle(view.printer?.mat)}>
      {view.over === "gone" ? (
        <div><h2 className="text-xl">No longer listed</h2><p className="mt-2 mb-5 text-sm text-ash">This design has been taken down, either by the person who made it or by us, so we cannot print it any more.</p><Link href="/designs" className="btn btn-go w-full">Explore other designs</Link></div>
      ) : view.over ? (
        view.asking && !view.hand.length
          ? <div><h2 className="text-xl">We stopped looking</h2><p className="mt-2 mb-5 text-sm text-ash">Nobody gave you a price in {POLICY.quoteDays} days. You can ask again. A different material or a smaller part may be easier to place.</p><button type="button" className="btn btn-go w-full" disabled={busy} onClick={() => change({})}>Try again</button></div>
          : <div><h2 className="text-xl">This price has run out</h2><p className="mt-2 mb-5 text-sm text-ash">Prices are held for {POLICY.quoteDays} days. Material costs and queues change after that.</p><button type="button" className="btn btn-go w-full" disabled={busy} onClick={() => change({})}>Get today’s price</button></div>
      ) : view.lost ? (
        <div><h2 className="text-xl">{view.lost} cannot take this now</h2><p className="mt-2 mb-5 text-sm text-ash">They gave you this price, but they are not taking orders at the moment. {view.hand.length ? "You can choose somebody else." : "We can ask other makers. It costs nothing."}</p><button type="button" className="btn btn-go w-full" disabled={busy} onClick={() => change({ printerId: null })}>{view.hand.length ? (view.hand.length === 1 ? "See the other price" : "See the other prices") : "Ask other makers"}</button></div>
      ) : (
        <>
          {!byHand && (view.basis === "manual" ? <Chosen {...{ view, busy, change }} /> : view.printer && <By p={view.printer} />)}
          {/* In one place whatever the slicer finds, so a suburb they are typing outlives its answer. */}
          {!(byHand && (view.hand.length || view.asking)) && <Where {...{ view, wish, place, change }} />}
          {byHand ? <ByHand {...{ view, link, emails, busy, change, look }} /> : waiting && !p ? (
            <div className="mt-6"><Working>{view.status === "analysing" ? "Reading the file and measuring the part." : <>Slicing it for {view.printer ? <>a {view.printer.model} in {view.printer.suburb}</> : "the nearest printer"}. This usually takes under a minute.</>}</Working>{line && line.ahead >= 5 && <InLine {...line} />}</div>
          ) : p && (
            <div className={cx("mt-5 transition-opacity", busy && "opacity-50")} aria-busy={busy}>
              <Docket lines={lines} totalCents={p.totalCents} foot={p.gstIncludedCents ? `Includes ${money(p.gstIncludedCents)} GST` : "This maker is not registered for GST"} />
              {t && <p className="mt-4 text-sm"><b>{view.delivery === "collect" ? "Ready to collect" : "Posted"} by {dayLong(t.dispatchBy)}.</b>{t.arriveFrom && t.arriveTo && view.delivery === "ship" && <> Should arrive {dayRange(t.arriveFrom, t.arriveTo)}.</>} <span className="text-ash">Estimates, counted from today. They skip public holidays and the days this maker is closed.</span></p>}
            </div>
          )}
          {!byHand && ready && p && (speck && !sure ? (
            <div className="mt-6 border-t-2 border-ink pt-5">
              <h2 className="text-xl">Check the size first</h2>
              <p className="mt-2 text-sm">We read this file as {speck} mm long. If it was drawn in another unit, pick the right one under the picture and the price follows.</p>
              <button type="button" className="btn btn-plain mt-4 w-full" onClick={() => setSure(true)}>It really is {speck} mm long</button>
            </div>
          ) : <Pay {...{ view, busy: busy || unsure, who, mode, emails, look }} />)}
        </>
      )}
      {error && <Problem className="mt-4">{error}</Problem>}
    </div>
  );
}

function Where({ view, wish, place, change }: { view: QuoteView; wish?: Change; place: Suburb | null; change: (c: Change) => void }) {
  const [edit, setEdit] = useState(false);
  const to = view.destination ?? place;
  const ways = view.deliveries;
  return (
    <div>
      {to && !edit ? (
        <p className="flex items-baseline justify-between gap-4"><span>To <b>{to.suburb} {to.state} {to.postcode}</b></span><button type="button" className="link text-sm" onClick={() => setEdit(true)}>Change</button></p>
      ) : (
        <SuburbField label="Where is it going?" hint={!to ? "Finds the nearest maker and the real delivery price." : view.basis === "manual" ? "The postage was worked out for one suburb, so a new one means asking makers again." : undefined} locate autoFocus={edit} onPick={(s) => { setEdit(false); change({ place: suburbText(s) }); }} />
      )}
      {ways.length > 1 && (
        <div className="mt-3.5 grid gap-1.5">
          {ways.map((d) => (
            <label key={d.id} className="choice cursor-pointer items-center gap-3 px-3.5 py-2 text-sm leading-tight">
              <input type="radio" name="delivery" className="tick" checked={wish?.shippingRateId ? wish.shippingRateId === d.id : view.delivery === d.method && (view.shippingId === d.id || ways.filter((x) => x.method === d.method).length === 1)} onChange={() => change({ delivery: d.method, shippingRateId: d.id })} />
              <span className="flex-1">{d.label}{d.transit && <span className="block text-ash">{d.transit.min === d.transit.max ? count(d.transit.min, "business day") : `${d.transit.min} to ${d.transit.max} business days`} in the post</span>}</span>
              <span className="figures font-bold">{d.priceCents ? money(d.priceCents) : "Free"}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Pay({ view, busy, who, mode, emails, look }: { view: QuoteView; busy: boolean; who: Who; mode: Props["mode"]; emails: boolean; look: () => void }) {
  const ships = view.delivery === "ship";
  const known = !!who.name && !!who.email && (!ships || (!!who.line1 && !!who.suburb && who.suburb.postcode === view.destination?.postcode && who.suburb.suburb === view.destination?.suburb));
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(!known);
  const total = view.price!.totalCents;
  if (mode === "off") return <Notice className="mt-6" title="You cannot order yet">We are not taking orders and payments yet. Your price stays on this page.</Notice>;
  return (
    <div className="mt-6">
      {!open && !known ? <button type="button" className="btn btn-go w-full" disabled={busy} onClick={() => setOpen(true)}>Order this print</button> : (
        <Form action={pay} quiet onError={look}>
          <input type="hidden" name="quoteIds" value={view.id} /><input type="hidden" name="agreed" value={total} /><input type="hidden" name="ships" value={ships ? "1" : "0"} />
          {typing ? (
            <div className="mb-5 grid gap-4 border-t-2 border-ink pt-5">
              <TextField label="Full name" name="name" autoComplete="name" defaultValue={who.name} autoFocus={open} required />
              <TextField label="Email" name="email" type="email" autoComplete="email" inputMode="email" defaultValue={who.email || view.askedWith.email || ""} hint="For your receipt and tracking. No account needed." required />
              {emails && <RemindTick />}
              {ships && (
                <>
                  <TextField label="Street address" name="line1" autoComplete="shipping address-line1" defaultValue={who.line1} required />
                  <TextField label="Unit or company" name="line2" autoComplete="shipping address-line2" defaultValue={who.line2} optional />
                  <SuburbField key={view.destination ? suburbText(view.destination) : "none"} label="Suburb" value={view.destination} />
                </>
              )}
            </div>
          ) : (
            <div className="mb-5 flex items-baseline justify-between gap-4 border-t-2 border-ink pt-4 text-sm">
              <p>{who.name}, {who.email}{ships && <><br />{[who.line1, who.line2, `${who.suburb!.suburb} ${who.suburb!.state} ${who.suburb!.postcode}`].filter(Boolean).join(", ")}</>}</p>
              <button type="button" className="link" onClick={() => setTyping(true)}>Change</button>
              {Object.entries({ name: who.name, email: who.email, line1: who.line1, line2: who.line2, place: who.suburb ? suburbText(who.suburb) : "" }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            </div>
          )}
          <Submit className="w-full" busy="Opening payment" disabled={busy}>{`Pay ${money(total)}`}</Submit>
          <FormMessage />
          <p className="mt-3 text-sm text-ash">{mode === "simulated" ? "Test site. No card is asked for and no money moves." : "You pay on Stripe’s secure page. The maker is paid after your print arrives."}</p>
          <Agree by="paying" also="you are 18 or older" refunds />
        </Form>
      )}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-5"><Bagged {...{ view, changing: busy, look }} /></div>
    </div>
  );
}

function Bagged({ view, changing, look }: { view: QuoteView; changing: boolean; look: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  if (view.inBag) return <p className="text-sm">In your bag. <Link href="/bag" className="link font-bold">Open your bag</Link></p>;
  return <><button type="button" className="btn-quiet text-sm" disabled={busy || changing} onClick={async () => { setBusy(true); setSaid(""); const r = await reach(() => toggleBag(view.id, true)); setSaid(r.error ?? ""); setBusy(false); look(); }}>{busy ? "Adding" : "Add to bag and keep looking"}</button>{said && <Problem className="mt-1 w-full">{said}</Problem>}</>;
}

/** Whose hands it will be in, before anything about money. */
const By = ({ p }: { p: PrinterCard }) => <div className="mb-5 border-b border-line pb-4"><p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-lg"><NameStrip name={p.makerName} mat={p.mat} href={`/printers/${p.makerSlug}`} />{" "}prints it</p><p className="mt-1 text-sm text-ash">In {where(p)}</p></div>;

/** Who gave the price, for a part a person priced. */
function Chosen({ view, busy, change }: { view: QuoteView; busy: boolean; change: (c: Change) => void }) {
  const h = view.hand.find((x) => x.chosen);
  if (!h) return null;
  return (
    <div className="mb-5 border-b border-line pb-5 text-sm">
      <p className="mb-2"><NameStrip name={h.maker} mat={h.mat} href={`/printers/${h.slug}`} /></p>
      <p>In {h.suburb} {h.state}. They looked at your part and gave you this price. {h.isDemo && <DemoTag />}</p>
      {h.note && <p className="mt-1.5 font-text text-base">{h.note}</p>}
      {view.hand.length > 1 && <button type="button" className="link mt-1.5" disabled={busy} onClick={() => change({ printerId: null })}>See the other {view.hand.length === 2 ? "price" : "prices"}</button>}
    </div>
  );
}

/** Changing the file is the other way out when no printer will take it as it is. */
const Repair = ({ children }: { children: ReactNode }) => <p className="mt-4 text-sm">{children} <Link className="link" href="/brief?for=print-prep">Have a designer change it</Link>.</p>;

/** When the slicer cannot price a part, people can. */
function ByHand({ view, link, emails, busy, change, look }: { view: QuoteView; link: string | null; emails: boolean; busy: boolean; change: (c: Change) => void; look: () => void }) {
  const mails = !link && emails && !!view.askedWith.email, back = link && <WayBack className="mt-5" what="price" action={tellMePrice} send={{ quoteId: view.id }} onDone={look} link={link} email={view.askedWith.email} live={emails} />;
  const a = view.asking, until = dayMonth(view.expiresAt), alt = view.otherWay, speck = speckOf(view.part), elsewhere = view.materials.some((m) => m.makers > 0 && m.id !== view.materialId);
  const other = alt && <button type="button" className="btn btn-go mt-5 w-full" disabled={busy} onClick={() => change({ delivery: alt.method, shippingRateId: null })}>{alt.method === "collect" ? `Collect it in ${alt.suburb}` : "Have it posted instead"}</button>;
  if (view.hand.length) return (
    <div>
      <h2 className="text-xl">{count(view.hand.length, "maker has", "makers have")} given you a price</h2>
      {!!a?.looking && <p className="mt-1.5 text-sm text-ash">{count(a.looking, "more maker is", "more makers are")} still looking.</p>}
      <ul className="mt-4 grid gap-5">
        {view.hand.map((h) => (
          <li key={h.id} className="border-t-2 border-ink pt-4">
            <p className="flex items-baseline justify-between gap-4"><span><NameStrip name={h.maker} mat={h.mat} />{" "}<span className="mt-1 block text-sm text-ash">{h.suburb} {h.state} {h.isDemo && <DemoTag />}</span></span><b className="figures text-lg">{money(h.itemsCents + h.shippingCents)}</b></p>
            <p className="figures mt-1 text-sm text-ash">{money(h.itemsCents)} plus {h.shippingCents ? `${money(h.shippingCents)} delivery` : "free collection"}. Ready in {count(h.productionDays, "working day")}. Good until {dayMonth(h.until)}.</p>
            {h.note && <p className="mt-2 font-text">{h.note}</p>}
            <Form action={takeHandQuote} onDone={look} className="mt-3"><input type="hidden" name="quoteId" value={view.id} /><input type="hidden" name="manualId" value={h.id} /><Submit className="w-full" look={view.hand.length > 1 ? "plain" : "go"} busy="Choosing">{`Choose ${h.maker}`}</Submit></Form>
          </li>
        ))}
      </ul>
    </div>
  );
  if (a?.looking) return (
    <div>
      <h2 className="text-xl">Waiting for makers to answer</h2>
      <p className="mt-2">{count(a.looking, "maker is", "makers are")} looking at your part. Their prices will show here{mails && ", and we will email you"}.</p>
      <p className="mt-2 text-sm text-ash">If somebody passes, or takes longer than {count(POLICY.askHours, "hour")}, we ask the next nearest.</p>
      {back}
    </div>
  );
  if (a) return (
    <div>
      <h2 className="text-xl">Nobody can print this yet</h2>
      <p className="mt-2">{a.asked ? `We asked ${count(a.asked, "maker")} and ${a.asked === 1 ? "they cannot do it" : "none of them can do it"}.` : "No maker who could do this is taking orders right now."} We keep looking until {until}. When somebody can, we ask them, and their price shows here{mails && ". We will email you too"}.</p>
      {other}
      {back}
      {elsewhere && <p className="mt-4 text-sm">Another material may be easier to place. You can change it on this page.</p>}
      {a.asked > 0 && <Repair>{elsewhere ? "Or make" : "You can also make"} the part itself easier to print.</Repair>}
    </div>
  );
  const n = view.couldAsk, nobody = !n, instead = nobody && !alt && !speck ? view.materials.filter((m) => m.free && m.id !== view.materialId).map((m) => m.name) : [];
  const mine = view.materials.find((m) => m.id === view.materialId), full = nobody && !alt && !speck && !!mine?.makers && !mine.free;
  const ask = (
    <Form action={askMakers} onDone={look} className="mt-5 grid gap-4">
      <input type="hidden" name="quoteId" value={view.id} />
      <TextArea label="Anything they should know" name="note" optional rows={3} maxLength={1000} defaultValue={view.askedWith.note} placeholder="What it is for, and which sizes matter most" />
      <Submit look={alt || speck ? "plain" : "go"} busy={nobody ? "One moment" : "Asking"}>{nobody ? "Keep looking for me" : "Ask makers for a price"}</Submit>
    </Form>
  );
  const terms = <p className="mt-2 text-sm text-ash">{nobody ? "We can keep looking. When somebody can do it, their price shows here. It costs nothing, and you do not have to buy it."
    : `The ${n === 1 ? "nearest maker who could do it looks at the part and gives" : `${["", "", "two ", "three "][n] ?? ""}nearest makers who could do it look at the part and give`} you a price by hand. It costs nothing to ask.`}</p>;
  return (
    <div>
      <h2 className="mt-5 border-t-2 border-ink pt-5 text-xl">{alt ? (alt.method === "collect" ? "This one has to be collected" : "This one has to be posted") : speck ? "Check the size first" : full ? "Everybody who prints this is busy" : instead.length ? `Nobody can print this in ${mine?.name} yet` : nobody ? "Nobody can print this yet" : "This one needs a person"}</h2>
      <p className="mt-2">{speck ? `We read this file as ${speck} mm long, which is too small to price. If it was drawn in another unit, pick the right one under the picture and the price follows.` : full ? `The makers who do this in ${mine!.name} have as many jobs as they can take. A place comes free when one of those is finished.` : view.problem}{alt?.method === "collect" && alt.distanceKm !== null && ` The nearest is ${km(alt.distanceKm).toLowerCase()} away.`}</p>
      {instead.length > 0 && <p className="mt-3 font-bold">Somebody can print it in {new Intl.ListFormat("en-AU", { type: "disjunction" }).format(instead)}. Choose that under Material and the price follows.</p>}
      {speck ? (
        <details className="mt-5 text-sm"><summary className="link w-fit cursor-pointer">It really is that small</summary>{terms}{ask}</details>
      ) : alt ? (
        <>
          {other}
          <details className="mt-5 text-sm"><summary className="link w-fit cursor-pointer">{!nobody ? "Or ask makers for a price by hand" : alt.method === "collect" ? "Or wait for somebody who can post it" : "Or wait for somebody you can collect it from"}</summary>{terms}{ask}</details>
        </>
      ) : <>{terms}{ask}</>}
      {!speck && <Repair>Problem with the file itself?</Repair>}
    </div>
  );
}

/** On a phone the total stays in reach while the options are being changed. */
function Bar({ view, ready, waiting, target }: { view: QuoteView; ready: boolean; waiting: boolean; target: React.RefObject<HTMLDivElement | null> }) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    if (!target.current) return;
    const o = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.12 });
    o.observe(target.current);
    return () => o.disconnect();
  }, [target]);
  if (seen || !(ready || waiting)) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-4 border-t-2 border-ink bg-paper px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <p className="figures leading-tight">{ready && !waiting ? <><b className="text-xl tracking-tight">{money(view.price!.totalCents)}</b><span className="block text-xs text-ash">including delivery</span></> : <span className="text-sm">Working out the price</span>}</p>
      <button type="button" className="btn btn-go" disabled={!ready} onClick={() => target.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Go to order</button>
    </div>
  );
}
