import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { DemoTag } from "./bits";
import { WorkTabs } from "./work-tabs";

/** The sign in the window: black when open, white when not. */
export function ShopSign({ open, children }: { open: boolean; children: ReactNode }) {
  return <span className={cx("inline-flex min-h-10 items-center rounded-[7px] px-3.5 leading-none font-extrabold tracking-tight", open ? "bg-ink text-paper shadow-[inset_0_0_0_2px_#000,inset_0_0_0_3.5px_#fff]" : "bg-paper shadow-[inset_0_0_0_2px_#fff,inset_0_0_0_4px_#000]")}>{children}</span>;
}

/** The top of every page people work from: whose it is, whether it is open, and where to go. */
export function WorkBar({ name, isDemo, sign, action, tabs, label }: { name: ReactNode; isDemo?: boolean; sign?: ReactNode; action?: ReactNode; tabs: { href: string; label: string; n?: number }[]; label: string }) {
  return (
    <div className="bg-road">
      <div className="wrap flex flex-wrap items-center justify-between gap-x-8 gap-y-3 pt-6 pb-5">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xl leading-tight font-extrabold tracking-tight">{name}{isDemo && <DemoTag />}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">{sign}{action}</div>
      </div>
      <WorkTabs label={label} items={tabs} />
    </div>
  );
}
