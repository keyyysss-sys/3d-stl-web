"use client";

import { useState, type ReactNode } from "react";
import { asTitle, HOBBIES } from "@/lib/hobbies";
import { MATS, matStyle } from "@/lib/mats";
import { MatBand } from "@/ui/mat";
import { NameTag } from "@/ui/name-tag";

/**
 * Write your name on a tag before you sign up for anything. The whole band is your mat, so it takes the colour you pick.
 * What you choose goes along to the first step of setting up. Without JavaScript it is a plain form that does the same.
 */
export function TryTag({ place, children }: { place: string | null; children: ReactNode }) {
  const [name, setName] = useState(""), [mat, setMat] = useState<string>(MATS[0].id), [into, setInto] = useState("");
  return (
    <MatBand mat={mat} aria-labelledby="sell" className="grid items-center gap-x-[calc(var(--cm)*3)] gap-y-[calc(var(--cm)*1.5)] pt-[calc(var(--cm)*3)] pb-[calc(var(--cm)*3)] lg:grid-cols-[minmax(0,1fr)_calc(var(--cm)*20)]">
      <div>{children}</div>
      <form action="/sell/start">
        <NameTag big tag={{ does: `Prints ${place ? `in ${place}` : "near you"}`, name: name.trim() || "Your name", into: into ? [into] : [], mat }} className="z-10 mr-[calc(var(--cm)*3)]" />
        <div className="lying -mt-4 ml-[var(--cm)] grid sm:ml-[calc(var(--cm)*2)] gap-4 rounded-picture bg-paper p-5 pt-9 text-ink sm:p-6 sm:pt-10">
          <div><label htmlFor="tag-name" className="mb-1.5 block text-sm font-bold">What should people call you?</label><input id="tag-name" name="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" /></div>
          <div><label htmlFor="tag-into" className="mb-1.5 block text-sm font-bold">What are you into?</label><select id="tag-into" name="into" className="input" value={into} onChange={(e) => setInto(e.target.value)}><option value="">Choose one for now</option>{HOBBIES.map((h) => <option key={h.id} value={h.id}>{asTitle(h)}</option>)}</select></div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-bold">Pick your mat</legend>
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {MATS.map((m) => <label key={m.id} title={m.name} className="block size-11 cursor-pointer rounded-control border-[3px] border-paper bg-mat outline-2 outline-transparent has-checked:outline-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink" style={matStyle(m.id)}><input type="radio" name="mat" value={m.id} checked={mat === m.id} onChange={() => setMat(m.id)} className="sr-only" /><span className="sr-only">{m.name}</span></label>)}
            </div>
          </fieldset>
          <button className="btn btn-go mt-1 w-full">Set up your workshop</button>
          <p className="text-sm text-ash">Free to join. It helps to have your printer’s model and your filament prices handy.</p>
        </div>
      </form>
    </MatBand>
  );
}
