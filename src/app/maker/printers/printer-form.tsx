"use client";

import Link from "next/link";
import { useState } from "react";
import { savePrinterForm } from "@/app/actions/making";
import { cx } from "@/lib/cx";
import { date, duration, money, size } from "@/lib/format";
import type { Worked } from "@/server/catalogue/prices";
import type { ModelChoice } from "@/server/orders/maker-view";
import { whatYouKeep } from "@/server/quotes/pricing";
import { Swatch } from "@/ui/bits";
import { BuildSpace } from "@/ui/build-space";
import { Form, MoneyField, Submit, TextArea, TextField, Tick } from "@/ui/form";

type Colour = { name: string; hex: string };
type Shelf = Record<string, { price: string; inStock: boolean; colours: Colour[] }>;
export type SavedPrinter = { id: string; modelId: string; nickname: string; nozzleHardened: boolean; hasEnclosure: boolean; hasFiltration: boolean; limitations: string; hourlyRateCents: number; setupFeeCents: number; minimumJobCents: number; materials: { materialId: string; pricePerKgCents: number; inStock: boolean; colours: Colour[] }[] };

const COMMON: Colour[] = [["Black", "#17181a"], ["White", "#f4f4f1"], ["Grey", "#8b9096"], ["Red", "#c5281c"], ["Orange", "#f0801a"], ["Yellow", "#ffc800"], ["Green", "#2f8f4e"], ["Blue", "#1f5fbf"], ["Brown", "#7a4f32"], ["Clear", "#dfe6ea"]].map(([name, hex]) => ({ name, hex }));
const cents = (v: string) => Math.max(0, Math.round((Number.parseFloat(v.replace(/[$,\s]/g, "")) || 0) * 100));

/** One printer: what it is, what is loaded, and what it costs. Only materials the manufacturer lists can be chosen. */
export function PrinterForm({ models, printer, setup, examples, feeBps }: { models: ModelChoice[]; printer?: SavedPrinter; setup?: boolean; examples: Worked[]; feeBps: number }) {
  const [modelId, setModel] = useState(printer?.modelId ?? "");
  const [shelf, setShelf] = useState<Shelf>(() => Object.fromEntries((printer?.materials ?? []).map((m) => [m.materialId, { price: String(m.pricePerKgCents / 100), inStock: m.inStock, colours: m.colours }])));
  const [hard, setHard] = useState(!!printer?.nozzleHardened), [box, setBox] = useState(!!printer?.hasEnclosure), [air, setAir] = useState(!!printer?.hasFiltration);
  const [hour, setHour] = useState(printer ? (printer.hourlyRateCents / 100).toFixed(2) : ""), [fee, setFee] = useState(printer ? (printer.setupFeeCents / 100).toFixed(2) : ""), [least, setLeast] = useState(printer ? (printer.minimumJobCents / 100).toFixed(2) : "0");
  const m = models.find((x) => x.id === modelId), hardened = hard || !!m?.stockNozzleHardened, enclosed = m?.enclosure === "enclosed" || (m?.enclosure === "optional" && box);
  const why = (x: ModelChoice["materials"][number]) => [x.needsHardened && !hardened && "a hardened nozzle", x.needsEnclosure && !enclosed && "a closed printer", x.needsFiltration && !air && "filtered or vented air"].filter(Boolean).join(" and ");
  const usable = m?.materials.filter((x) => shelf[x.id] && !why(x)) ?? [];
  const posted = usable.map((x) => ({ materialId: x.id, pricePerKgCents: cents(shelf[x.id].price), inStock: shelf[x.id].inStock, colours: shelf[x.id].colours }));
  const put = (id: string, v: Partial<Shelf[string]> | null) => setShelf(({ [id]: was, ...rest }) => (v === null ? rest : { ...rest, [id]: { ...(was ?? { price: "", inStock: true, colours: [] }), ...v } }));
  const first = posted.find((x) => x.pricePerKgCents > 0), trial = m && first && cents(hour) ? examples.flatMap((e) => { const run = e.runs.find((r) => r.modelId === m.id); return run ? [{ title: e.title, run, keep: whatYouKeep(run, { hourlyRateCents: cents(hour), setupFeeCents: cents(fee), minimumJobCents: cents(least), pricePerKgCents: first.pricePerKgCents }, feeBps) }] : []; }).slice(0, 3) : [];

  return (
    <Form action={savePrinterForm} className="grid gap-9">
      {printer && <input type="hidden" name="printerId" value={printer.id} />}
      {setup && <input type="hidden" name="setup" value="1" />}
      <input type="hidden" name="materials" value={JSON.stringify(posted)} />
      <div className="grid gap-x-12 gap-y-6 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="grid content-start gap-5">
          <label className="block text-sm"><span className="mb-1.5 block font-bold">Which printer is it?</span>
            <select name="modelId" className="input" value={modelId} onChange={(e) => { setModel(e.target.value); setShelf({}); }} disabled={!!printer}><option value="">Choose your model</option>{models.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            {printer && <input type="hidden" name="modelId" value={modelId} />}
          </label>
          {!printer && <p className="-mt-3 text-sm text-ash">Not here? We only list printers whose real figures we have checked. <a className="link" href="/how-it-works#printers">See the list and our sources</a>.</p>}
          {m && (
            <>
              <TextField label="What do you call it?" name="nickname" defaultValue={printer?.nickname} maxLength={40} hint="Shown to you on each job, so you know which machine to use." placeholder="e.g. Left bench" />
              <fieldset className="grid gap-3"><legend className="mb-2 text-sm font-bold">What have you added to it?</legend>
                {m.stockNozzleHardened ? <p className="text-sm">It comes with a hardened nozzle ({m.stockNozzle}).</p> : <Tick label="A hardened nozzle and extruder gear" name="nozzleHardened" checked={hard} onChange={(e) => setHard(e.target.checked)} hint={`It comes with ${m.stockNozzle}. Carbon-filled plastics wear that out.`} />}
                {m.enclosure === "optional" && <Tick label="The closed cabinet for it" name="hasEnclosure" checked={box} onChange={(e) => setBox(e.target.checked)} />}
                {m.enclosure === "enclosed" && <input type="hidden" name="hasEnclosure" value="on" />}
                <Tick label="Filtered air, or a vent to the outside" name="hasFiltration" checked={air} onChange={(e) => setAir(e.target.checked)} hint={m.filtration === "carbon" ? "This model has a carbon filter. Tick this if yours is fitted and working." : m.filtration === "unconfirmed" ? "We could not confirm that this model comes with a filter, so please check yours." : "ABS and ASA give off fumes, so we only allow them with this."} />
              </fieldset>
            </>
          )}
        </div>
        {m && <div><BuildSpace fit dims size={m.usable} className="mx-auto max-w-64" /><p className="mt-3 text-sm">Prints up to {size(...m.usable)}.{m.limitations && ` ${m.limitations}`}</p><p className="mt-1 text-sm text-ash">Checked against the manufacturer’s own pages on {date(`${m.verifiedOn}T00:00:00Z`)}.</p></div>}
      </div>

      {m && (
        <>
          <fieldset className="border-t-2 border-ink pt-5">
            <legend className="float-left mb-1 w-full text-xl font-extrabold tracking-tight">What can you print with?</legend>
            <p className="clear-both text-sm text-ash">Tick what you keep on the shelf, set a price and pick the colours you have.</p>
            <ul className="mt-4 border-t border-line">
              {m.materials.map((x) => {
                const row = shelf[x.id], block = why(x);
                return (
                  <li key={x.id} className="border-b border-line py-3.5">
                    <label className={cx("flex items-start gap-3", block && "text-ash")}>
                      <input type="checkbox" className="tick" checked={!!row && !block} disabled={!!block} onChange={(e) => put(x.id, e.target.checked ? {} : null)} />
                      <span className="pt-0.5"><b>{x.name}</b>{block && <span className="block text-sm">Needs {block}{x.requirement && ` (${x.requirement.toLowerCase()})`}.</span>}</span>
                    </label>
                    {row && !block && (
                      <div className="mt-3 grid gap-x-6 gap-y-4 pl-9 md:grid-cols-[11rem_minmax(0,1fr)]">
                        <div>
                          <label className="block text-sm"><span className="mb-1.5 block font-bold">Price per kilo</span><span className="relative block"><span aria-hidden className="absolute inset-y-0 left-3.5 flex items-center text-ash">$</span><input inputMode="decimal" className="input input-sm figures pl-7" value={row.price} onChange={(e) => put(x.id, { price: e.target.value.slice(0, 8) })} /></span></label>
                          <label className="mt-3 flex items-center gap-2.5 text-sm"><input type="checkbox" className="tick" checked={row.inStock} onChange={(e) => put(x.id, { inStock: e.target.checked })} />In stock now</label>
                        </div>
                        <Colours value={row.colours} onChange={(colours) => put(x.id, { colours })} material={x.name} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <section className="grid gap-x-12 gap-y-6 border-t-2 border-ink pt-5 md:grid-cols-[minmax(0,1fr)_19rem]">
            <div>
              <h3 className="text-xl">What do you charge?</h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <MoneyField label="Per printing hour" name="hourlyRateCents" value={hour} onChange={(e) => setHour(e.target.value)} defaultValue={undefined} />
                <MoneyField label="To set up a job" name="setupFeeCents" value={fee} onChange={(e) => setFee(e.target.value)} defaultValue={undefined} />
                <MoneyField label="Smallest job" name="minimumJobCents" value={least} onChange={(e) => setLeast(e.target.value)} defaultValue={undefined} />
              </div>
              <TextArea className="mt-4" label="Anything it is not good at" name="limitations" optional rows={2} maxLength={500} defaultValue={printer?.limitations} hint="Customers see this. Being straight about limits saves refunds." />
            </div>
            <div aria-live="polite" className="self-start bg-road p-5">
              <h4 className="text-base">What that would earn you</h4>
              {trial.length ? <ul className="figures mt-2 text-sm">{trial.map((t) => <li key={t.title} className="flex items-baseline justify-between gap-5 border-b border-line py-2 last:border-0"><span>{t.title}<span className="block text-ash">{duration(t.run.printSeconds)}, customer pays {money(t.keep.itemsCents)}</span></span><b>{money(t.keep.itemsCents - t.keep.platformFeeCents)}</b></li>)}</ul> : <p className="mt-2 text-sm text-ash">Set an hourly price and at least one material price to see it worked out on real jobs.</p>}
            </div>
          </section>
          <div className="flex flex-wrap items-center gap-x-6"><Submit busy="Saving">{printer ? "Save printer" : "Add this printer"}</Submit>{printer && <Link href="/maker/printers" className="btn-quiet inline-flex items-center">Cancel</Link>}</div>
        </>
      )}
    </Form>
  );
}

function Colours({ value, onChange, material }: { value: Colour[]; onChange: (v: Colour[]) => void; material: string }) {
  const [name, setName] = useState(""), [hex, setHex] = useState("#7b4bb3");
  const has = (n: string) => value.some((c) => c.name.toLowerCase() === n.toLowerCase());
  const add = () => { if (name.trim() && !has(name.trim())) { onChange([...value, { name: name.trim(), hex }]); setName(""); } };
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-bold">Colours you have<span className="sr-only"> in {material}</span></legend>
      <div className="flex flex-wrap gap-2">
        {[...COMMON, ...value.filter((c) => !COMMON.some((x) => x.name === c.name))].map((c) => (
          <label key={c.name} className="choice min-h-11 cursor-pointer items-center gap-2 px-3 text-sm"><input type="checkbox" className="sr-only" checked={has(c.name)} onChange={(e) => onChange(e.target.checked ? [...value, c] : value.filter((x) => x.name !== c.name))} /><Swatch hex={value.find((x) => x.name === c.name)?.hex ?? c.hex} />{c.name}</label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="contents"><span className="sr-only">Another colour in {material}</span><input className="input input-sm w-44!" placeholder="Another colour" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /></label>
        <label className="contents"><span className="sr-only">Its shade</span><input type="color" value={hex} onChange={(e) => setHex(e.target.value)} className="h-11 w-12 cursor-pointer rounded-control border-[1.5px] border-ash bg-paper p-1" /></label>
        <button type="button" className="btn btn-sm btn-plain" onClick={add} disabled={!name.trim()}>Add</button>
      </div>
    </fieldset>
  );
}
