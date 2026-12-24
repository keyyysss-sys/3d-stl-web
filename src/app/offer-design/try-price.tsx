"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { platformFee } from "@/server/quotes/pricing";

/** The one sum a designer wants to see before joining. */
export function TryPrice({ feeBps }: { feeBps: number }) {
  const [price, setPrice] = useState("180");
  const cents = Math.min(5_000_000, Math.max(0, Math.round((Number.parseFloat(price) || 0) * 100)));
  return (
    <div className="figures grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-end gap-x-8 gap-y-3">
      <label className="block text-sm"><span className="mb-1.5 block font-bold">Your price</span><span className="relative block"><span aria-hidden className="absolute inset-y-0 left-4 flex items-center text-ash">$</span><input className="input pl-8" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></span></label>
      <p aria-live="polite"><span className="block text-sm text-ash">You keep, after our {feeBps / 100}%</span><span className="block text-3xl font-extrabold tracking-tight">{money(cents - platformFee(cents, feeBps))}</span></p>
    </div>
  );
}
