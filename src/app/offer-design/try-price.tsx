"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { platformFee } from "@/server/quotes/pricing";
import { Hourly } from "@/ui/hourly";

/** The two sums a designer wants to see before joining: what they keep, and what that is an hour. */
export function TryPrice({ feeBps, wage }: { feeBps: number; wage: number | null }) {
  const [price, setPrice] = useState("180"), [hours, setHours] = useState("4");
  const cents = Math.min(5_000_000, Math.max(0, Math.round((Number.parseFloat(price) || 0) * 100))), keep = cents - platformFee(cents, feeBps);
  return (
    <div className="figures">
      <div className="grid max-w-md grid-cols-2 gap-x-5">
        <label className="block text-sm"><span className="mb-1.5 block font-bold">Your price</span><span className="relative block"><span aria-hidden className="absolute inset-y-0 left-4 flex items-center text-ash">$</span><input className="input pl-8" inputMode="decimal" maxLength={8} value={price} onChange={(e) => setPrice(e.target.value)} /></span></label>
        <label className="block text-sm"><span className="mb-1.5 block font-bold">Hours it takes you</span><input className="input" inputMode="decimal" maxLength={5} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
      </div>
      <div aria-live="polite" className="mt-5">
        <p><span className="block text-sm text-ash">You keep, after our {feeBps / 100}%</span><span className="block text-3xl font-extrabold tracking-tight">{money(keep)}</span></p>
        <p className="mt-2 max-w-prose text-sm"><Hourly keepCents={keep} hours={hours} wage={wage} /></p>
      </div>
    </div>
  );
}
