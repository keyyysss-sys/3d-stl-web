"use client";

import Image from "next/image";
import { useState } from "react";
import { cx } from "@/lib/cx";
import { duration, grams, money } from "@/lib/format";
import type { Worked } from "@/server/catalogue/prices";
import { whatYouKeep } from "@/server/quotes/pricing";

/** Try your own prices against real jobs. The print times and weights come from slicer runs, not from us. */
export function Earn({ jobs, feeBps }: { jobs: Worked[]; feeBps: number }) {
  const models = [...new Map(jobs.flatMap((j) => j.runs).map((r) => [r.modelId, r.model]))];
  const [model, setModel] = useState(models[0]?.[0]);
  const [pick, setPick] = useState(jobs[0]?.slug);
  const [hour, setHour] = useState("3.50"), [kilo, setKilo] = useState("40"), [setup, setSetup] = useState("4"), [n, setN] = useState("1");
  const job = jobs.find((j) => j.slug === pick) ?? jobs[0], run = job?.runs.find((r) => r.modelId === model) ?? job?.runs[0];
  if (!job || !run) return null;
  const cents = (v: string) => Math.max(0, Math.round((Number.parseFloat(v) || 0) * 100)), quantity = Math.min(500, Math.max(1, Math.round(Number(n)) || 1));
  const p = whatYouKeep(run, { hourlyRateCents: cents(hour), pricePerKgCents: cents(kilo), setupFeeCents: cents(setup), minimumJobCents: 0 }, feeBps, quantity);
  const field = (label: string, value: string, set: (v: string) => void, unit?: string) => (
    <label className="block text-sm"><span className="mb-1.5 block font-bold">{label}</span><span className="relative block">{unit && <span aria-hidden className="absolute inset-y-0 left-3.5 flex items-center text-ash">{unit}</span>}<input inputMode="decimal" value={value} onChange={(e) => set(e.target.value.replace(/[^\d.]/g, "").slice(0, 7))} className={cx("input input-sm figures", unit && "pl-7")} /></span></label>
  );
  return (
    <div className="grid gap-x-12 gap-y-9 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div>
        <fieldset>
          <legend className="mb-3 text-sm font-bold">Pick a real job from our library</legend>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {jobs.map((j) => (
              <label key={j.slug} className="group cursor-pointer text-sm">
                <input type="radio" name="worked" className="peer sr-only" checked={j.slug === pick} onChange={() => setPick(j.slug)} />
                <span className="relative block aspect-square overflow-hidden rounded-picture outline-offset-3 outline-ink peer-checked:outline-[3px] peer-focus-visible:outline-[3px]" style={{ background: j.tint ?? undefined }}>{j.image && <Image src={j.image} alt="" fill sizes="10rem" className="object-cover" />}</span>
                <span className="mt-2.5 block leading-tight peer-checked:font-bold">{j.title}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <label className="col-span-2 block text-sm sm:col-span-4"><span className="mb-1.5 block font-bold">Your printer</span><select className="input input-sm" value={model} onChange={(e) => setModel(e.target.value)}>{models.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          {field("Per printing hour", hour, setHour, "$")}{field("Per kilo of plastic", kilo, setKilo, "$")}{field("To set up a job", setup, setSetup, "$")}{field("How many", n, setN)}
        </div>
        <p className="mt-3 text-sm text-ash">These are starting figures to play with, not a suggestion. You set your own.</p>
      </div>
      <div aria-live="polite" className="sheet sheet-flush figures self-start p-6">
        <p className="text-sm">{duration(p.printSeconds)} and {grams(p.grams)} for the {run.model}, from the slicer</p>
        <dl className="mt-3 text-sm">
          {([["Printing time", p.machineCents], ["Plastic", p.materialCents], ["Set-up", p.setupCents]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-b border-line py-2"><dt>{k}</dt><dd>{money(v)}</dd></div>)}
          <div className="flex justify-between gap-6 border-b border-line py-2 font-bold"><dt>The customer pays</dt><dd>{money(p.itemsCents)}</dd></div>
          <div className="flex justify-between gap-6 py-2"><dt>Our {feeBps / 100}% commission</dt><dd>−{money(p.platformFeeCents)}</dd></div>
        </dl>
        <p className="flex items-baseline justify-between gap-6 border-t-2 border-ink pt-3"><b>You keep</b><b className="text-3xl">{money(p.itemsCents - p.platformFeeCents)}</b></p>
        <p className="mt-2 text-xs text-ash">Postage is on top and all of it goes to you.</p>
      </div>
    </div>
  );
}
