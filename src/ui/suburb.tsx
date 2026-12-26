"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cx } from "@/lib/cx";
import { useForm } from "./form";

export type Suburb = { suburb: string; state: string; postcode: string };
export const suburbText = (s: Suburb) => `${s.suburb} ${s.state} ${s.postcode}`;

/**
 * Suburb or postcode with suggestions as you type. The choice is posted as text and looked up again on the
 * server, so it works without the list and nothing here has to be trusted.
 */
export function SuburbField({ name = "place", label = "Suburb or postcode", hideLabel, value, onPick, className, small, locate, placeholder = "e.g. Brunswick or 3056", hint, autoFocus }: { name?: string; label?: string; hideLabel?: boolean; value?: Suburb | null; onPick?: (s: Suburb) => void; className?: string; small?: boolean; /** Offer the device's location. */ locate?: boolean; placeholder?: string; hint?: string; autoFocus?: boolean }) {
  const id = useId();
  const [text, setText] = useState(value ? suburbText(value) : "");
  const [list, setList] = useState<Suburb[]>([]);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const [note, setNote] = useState("");
  const typed = useRef(false);
  const error = useForm().state.fields?.[name];

  useEffect(() => {
    if (!typed.current || text.trim().length < 2) return;
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      const r = await fetch(`/api/localities?q=${encodeURIComponent(text)}`, { signal: stop.signal }).catch(() => null);
      if (!r?.ok) return;
      const found = (await r.json()) as Suburb[];
      setList(found);
      setAt(found.length ? 0 : -1);
      setOpen(true);
      setNote(found.length ? "" : "No suburb matches that. Check the spelling or try the postcode.");
    }, 140);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [text]);

  const pick = (s: Suburb) => {
    typed.current = false;
    setText(suburbText(s));
    setOpen(false);
    setNote("");
    onPick?.(s);
  };
  const here = () => {
    setNote("Finding your suburb");
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      // Two decimals is about a kilometre: enough for a suburb, not enough for a house.
      const r = await fetch(`/api/localities?near=${coords.latitude.toFixed(2)},${coords.longitude.toFixed(2)}`).catch(() => null);
      const [s] = r?.ok ? ((await r.json()) as Suburb[]) : [];
      if (s) pick(s);
      else setNote("We could not match your location to an Australian suburb. Type it instead.");
    }, () => setNote("Your browser did not share a location. Type your suburb instead."), { maximumAge: 600_000, timeout: 10_000 });
  };

  return (
    <div className={className}>
      <label htmlFor={id} className={cx("mb-1.5 block text-sm font-bold", hideLabel && "sr-only")}>{label}</label>
      {hint && <p className="-mt-0.5 mb-2 text-sm text-ash">{hint}</p>}
      <div className="relative">
        <input
          id={id} name={name} value={text} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
          aria-invalid={error ? true : undefined} aria-describedby={note || error ? `${id}-note` : undefined} autoComplete="off" spellCheck={false} placeholder={placeholder} autoFocus={autoFocus} className={cx("input", small && "input-sm")}
          onChange={(e) => { typed.current = true; setText(e.target.value); if (e.target.value.trim().length < 2) { setOpen(false); setList([]); } }}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (!open || !list.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((n) => (n + 1) % list.length); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((n) => (n - 1 + list.length) % list.length); }
            else if (e.key === "Enter" && at >= 0) { e.preventDefault(); pick(list[at]); }
            else if (e.key === "Escape") setOpen(false);
          }}
        />
        <ul id={`${id}-list`} role="listbox" aria-label={label} hidden={!open || !list.length} className="absolute inset-x-0 top-full z-40 mt-1 max-h-72 overflow-auto rounded-control border-2 border-ink bg-paper py-1">
          {list.map((s, i) => (
            <li key={suburbText(s)} id={`${id}-${i}`} role="option" aria-selected={i === at} className={cx("flex cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5", i === at && "bg-ink text-paper")} onMouseDown={(e) => { e.preventDefault(); pick(s); }} onMouseEnter={() => setAt(i)}>
              <span className="font-bold">{s.suburb}</span><span className="figures text-sm">{s.state} {s.postcode}</span>
            </li>
          ))}
        </ul>
      </div>
      {(error || note) && <p id={`${id}-note`} role={error ? undefined : "status"} className={cx("mt-1.5 text-sm", error ? "font-bold text-stop" : "text-ash")}>{error ?? note}</p>}
      {locate && <button type="button" onClick={here} className="mt-2 text-sm link">Use my location</button>}
    </div>
  );
}
