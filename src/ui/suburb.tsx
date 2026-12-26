"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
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
  const typed = useRef(false), box = useRef<HTMLInputElement>(null);
  /** Set while what they typed has no list yet, so the one on screen, if any, answers something else. */
  const ask = useRef<{ now: () => void; drop: () => void } | null>(null);
  const error = useForm().state.fields?.[name];

  const pick = (s: Suburb) => {
    typed.current = false;
    setText(suburbText(s));
    setOpen(false);
    setNote("");
    onPick?.(s);
  };
  const take = useEffectEvent(pick);

  useEffect(() => {
    if (!typed.current || text.trim().length < 2) return;
    const stop = new AbortController();
    let first = false, sent = false;
    const look = async () => {
      sent = true;
      const found = await fetch(`/api/localities?q=${encodeURIComponent(text)}`, { signal: stop.signal }).then((r) => (r.ok ? (r.json() as Promise<Suburb[]>) : null)).catch(() => null);
      if (stop.signal.aborted) return;
      if (!found) { first = sent = false; setNote("We could not look that up. Please try again."); return; }
      ask.current = null;
      if (first && found.length) return take(found[0]);
      setList(found);
      setAt(found.length ? 0 : -1);
      setOpen(document.activeElement === box.current);
      setNote(found.length ? "" : "No suburb matches that. Check the spelling or try the postcode.");
    };
    // Long enough that somebody typing is asked about once, when they stop.
    const wait = setTimeout(look, 300), drop = () => { clearTimeout(wait); stop.abort(); ask.current = null; };
    ask.current = { drop, now: () => { first = true; clearTimeout(wait); if (!sent) void look(); } };
    return drop;
  }, [text]);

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
          ref={box} id={id} name={name} value={text} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
          aria-invalid={error ? true : undefined} aria-describedby={note || error ? `${id}-note` : undefined} autoComplete="off" spellCheck={false} placeholder={placeholder} autoFocus={autoFocus} className={cx("input", small && "input-sm")}
          onChange={(e) => { typed.current = true; setText(e.target.value); if (e.target.value.trim().length < 2) { setOpen(false); setList([]); } }}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            // Quicker than the list: they get the first match for what they typed, never for what they had typed before.
            if (e.key === "Enter" && ask.current) { e.preventDefault(); ask.current.now(); return; }
            if (!open || !list.length) return;
            // They are choosing from what they see, so it stays as it is.
            if (e.key === "ArrowDown") { e.preventDefault(); ask.current?.drop(); setAt((n) => (n + 1) % list.length); }
            else if (e.key === "ArrowUp") { e.preventDefault(); ask.current?.drop(); setAt((n) => (n - 1 + list.length) % list.length); }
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
