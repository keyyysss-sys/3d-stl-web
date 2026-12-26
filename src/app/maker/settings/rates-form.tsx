"use client";

import { useState } from "react";
import { saveRates } from "@/app/actions/making";
import { Form, Submit } from "@/ui/form";

export type Rate = { label: string; priceCents: number; maxGrams: number; maxLongestMm: number; transitDaysMin: number; transitDaysMax: number; sameStateOnly: boolean };
type Row = { key: number; label: string; price: string; grams: string; mm: string; min: string; max: string; state: boolean };
const num = (v: string) => Math.round(Number.parseFloat(v) || 0);
let next = 1;

/** Flat postage prices this maker promises to honour. Customers pay exactly these. */
export function RatesForm({ rates, state, setup }: { rates: Rate[]; state: string; setup?: boolean }) {
  const [rows, setRows] = useState<Row[]>(() => (rates.length ? rates.map((r) => ({ key: next++, label: r.label, price: (r.priceCents / 100).toFixed(2), grams: String(r.maxGrams), mm: String(r.maxLongestMm), min: String(r.transitDaysMin), max: String(r.transitDaysMax), state: r.sameStateOnly })) : [{ key: next++, label: "", price: "", grams: "", mm: "", min: "", max: "", state: false }]));
  const put = (key: number, v: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...v } : r)));
  const json = rows.map((r) => ({ label: r.label, priceCents: Math.round((Number.parseFloat(r.price) || 0) * 100), maxGrams: num(r.grams), maxLongestMm: num(r.mm), transitDaysMin: num(r.min), transitDaysMax: num(r.max), sameStateOnly: r.state }));
  const cell = (r: Row, k: "label" | "price" | "grams" | "mm" | "min" | "max", label: string, extra?: { unit?: string; before?: string; wide?: string; placeholder?: string }) => (
    <label className={`block text-sm ${extra?.wide ?? ""}`}><span className="mb-1 block font-bold">{label}</span><span className="relative block">{extra?.before && <span aria-hidden className="absolute inset-y-0 left-3 flex items-center text-ash">{extra.before}</span>}<input className={`input input-sm ${k === "label" ? "" : "figures"} ${extra?.before ? "pl-7" : ""} ${extra?.unit ? "pr-12" : ""}`} value={r[k]} placeholder={extra?.placeholder} inputMode={k === "label" ? "text" : "decimal"} maxLength={k === "label" ? 60 : 8} onChange={(e) => put(r.key, { [k]: e.target.value })} />{extra?.unit && <span aria-hidden className="absolute inset-y-0 right-3 flex items-center text-ash">{extra.unit}</span>}</span></label>
  );
  return (
    <Form action={saveRates}>
      {setup && <input type="hidden" name="setup" value="1" />}
      <input type="hidden" name="rates" value={JSON.stringify(json)} />
      <ul className="border-t border-line">
        {rows.map((r, i) => (
          <li key={r.key} className="border-b border-line py-5">
            <fieldset className="grid grid-cols-2 gap-x-4 gap-y-3.5 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]"><legend className="sr-only">Postage option {i + 1}</legend>
              {cell(r, "label", "What it is called", { wide: "col-span-2 md:col-span-1", placeholder: "e.g. Parcel post, small satchel" })}{cell(r, "price", "Price", { before: "$" })}{cell(r, "grams", "Up to", { unit: "g" })}{cell(r, "mm", "Longest side", { unit: "mm" })}
              <div className="col-span-2 grid grid-cols-2 gap-4 md:col-span-1">{cell(r, "min", "Quickest", { unit: "days" })}{cell(r, "max", "Slowest", { unit: "days" })}</div>
              <label className="col-span-2 flex items-center gap-2.5 self-end pb-2 text-sm md:col-span-2"><input type="checkbox" className="tick" checked={r.state} onChange={(e) => put(r.key, { state: e.target.checked })} />Only within {state}</label>
              <button type="button" className="btn-quiet self-end justify-self-start text-sm md:justify-self-end" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>Remove<span className="sr-only"> {r.label || `option ${i + 1}`}</span></button>
            </fieldset>
          </li>
        ))}
      </ul>
      {rows.length < 8 && <button type="button" className="btn-quiet mt-1 text-sm" onClick={() => setRows((all) => [...all, { key: next++, label: "", price: "", grams: "", mm: "", min: "", max: "", state: false }])}>Add another option</button>}
      <p className="mt-3 max-w-prose text-sm text-ash">Days are business days in the post, after you hand it over. Look up what your carrier charges you before you fill this in, because customers pay exactly this and you keep all of it.</p>
      <Submit look={setup ? "go" : "plain"} className="mt-5" busy="Saving">{setup ? "Save and go on" : "Save postage"}</Submit>
    </Form>
  );
}
