"use client";

import { useState, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { asTitle, HOBBIES, hobby, MOST_HOBBIES } from "@/lib/hobbies";
import { MATS, matStyle } from "@/lib/mats";
import { TextField, useField } from "./form";
import { NameTag } from "./name-tag";

/** Small enough to see the whole list at once. Once enough are picked, the others wait until one is taken off. */
export function HobbyField({ legend, hint, picked: from = [], onPick }: { legend: string; hint?: ReactNode; picked?: string[]; onPick?: (ids: string[]) => void }) {
  const [picked, setPicked] = useState(() => from.filter((h) => hobby(h))), full = picked.length >= MOST_HOBBIES, { id, error } = useField("into", hint);
  const set = (h: string, on: boolean) => { const next = on ? [...picked, h] : picked.filter((x) => x !== h); setPicked(next); onPick?.(next); };
  return (
    <fieldset aria-describedby={cx(hint ? `${id}-hint` : null, error ? `${id}-error` : null) || undefined}>
      <legend className="mb-1.5 text-sm font-bold">{legend}<span className="font-normal text-ash"> (up to {MOST_HOBBIES})</span></legend>
      {hint && <p id={`${id}-hint`} className="-mt-0.5 mb-2.5 text-sm text-ash">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {HOBBIES.map((h) => (
          <label key={h.id} className="choice min-h-11 cursor-pointer items-center px-3.5 text-sm has-checked:bg-ink has-checked:text-paper">
            <input type="checkbox" name="into" value={h.id} checked={picked.includes(h.id)} disabled={full && !picked.includes(h.id)} onChange={(e) => set(h.id, e.target.checked)} className="sr-only" />{asTitle(h)}
          </label>
        ))}
      </div>
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-stop">{error}</p>}
    </fieldset>
  );
}

/** How somebody introduces themselves. The tag beside the questions is the one customers will see. */
export function TagFields({ does, place, name = "", into = [], mat = "green", hint }: { does: "Prints" | "Designs"; place?: string; name?: string; into?: string[]; mat?: string; hint: ReactNode }) {
  const [who, setWho] = useState(name), [picked, setPicked] = useState(into), [m, setM] = useState(mat);
  return (
    <div className="grid gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="grid content-start gap-6">
        <TextField label="What should people call you?" name="displayName" value={who} onChange={(e) => setWho(e.target.value)} maxLength={60} autoComplete="given-name" hint={hint} />
        <HobbyField legend="What are you into?" hint="People like to be helped by somebody who shares their hobby. It never decides who gets a job." picked={into} onPick={setPicked} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">Pick your mat</legend>
          <p className="-mt-0.5 mb-2.5 text-sm text-ash">Your page and your name tag take its colour.</p>
          <div className="grid max-w-96 grid-cols-6 gap-2 sm:gap-2.5">
            {MATS.map((x) => (
              <label key={x.id} className="grid cursor-pointer justify-items-center gap-1 text-xs">
                <span className="block aspect-square w-full rounded-control border-[3px] border-paper outline-2 outline-transparent has-checked:outline-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink" style={matStyle(x.id)}>
                  <input type="radio" name="mat" value={x.id} checked={m === x.id} onChange={() => setM(x.id)} className="peer sr-only" />
                  <span aria-hidden className="mat-lines block size-full rounded-picture bg-mat! [--cm:0.625rem]" />
                </span>
                <span className={m === x.id ? "font-bold" : ""}>{x.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div aria-hidden className="mat h-fit p-6 pt-7 pl-7 lg:sticky lg:top-6" style={matStyle(m)}>
        <NameTag tag={{ does: place ? `${does} in ${place}` : does, name: who.trim() || "Your name", into: picked, mat: m }} className="min-h-32" />
      </div>
    </div>
  );
}
