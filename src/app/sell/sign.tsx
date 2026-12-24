"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";

const FACE = "absolute inset-0 grid place-items-center rounded-[18px] px-6 text-center text-[clamp(2.25rem,9vw,4.25rem)] leading-[.92] font-extrabold tracking-[-.04em] backface-hidden";

/** The sign in a workshop window. Turning it is what pausing does for a real maker. */
export function WindowSign() {
  const [open, setOpen] = useState(true);
  return (
    <div className="mx-auto w-full max-w-md">
      <svg viewBox="0 0 400 84" className="block w-full" aria-hidden><circle cx="200" cy="10" r="7" /><path d="M200 10 58 84M200 10 342 84" stroke="#000" strokeWidth="3" /></svg>
      <div className="aspect-[8/5] perspective-[1100px]">
        <div className={cx("relative h-full transition-transform duration-500 ease-out transform-3d", !open && "rotate-x-180")}>
          <p aria-hidden={!open} className={cx(FACE, "bg-ink text-paper shadow-[inset_0_0_0_6px_#000,inset_0_0_0_10px_#fff]")}>Open for work</p>
          <p aria-hidden={open} className={cx(FACE, "rotate-x-180 bg-paper shadow-[inset_0_0_0_4px_#000,inset_0_0_0_12px_#fff,inset_0_0_0_14px_#000]")}>Back on Monday</p>
        </div>
      </div>
      <p className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm"><button type="button" className="btn btn-sm btn-plain" onClick={() => setOpen((o) => !o)}>{open ? "Pause new work" : "Take work again"}</button><span role="status" className="min-w-52">{open ? "Jobs near you can come in." : "No new jobs until you turn it back."}</span></p>
    </div>
  );
}
