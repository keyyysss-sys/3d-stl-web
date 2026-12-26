import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { matStyle } from "@/lib/mats";
import { DemoTag } from "./bits";
import { WorkTabs } from "./work-tabs";

/** Whether somebody takes work. Nothing special when they do, a dashed outline when they do not. Never filled, so it cannot be taken for a button. */
export function Taking({ open, children }: { open: boolean; children: ReactNode }) {
  return <span className={cx("inline-flex min-h-10 items-center text-base leading-none font-bold", !open && "rounded-control border-2 border-dashed border-print px-3.5")}>{children}</span>;
}

/** The top of every page people work from, on their own mat: whose it is, whether they take work, and where to go. */
export function WorkBar({ name, person, mat, isDemo, state, action, tabs, label }: { name: ReactNode; /** Written in marker, as on a name tag. */ person?: boolean; mat?: string; isDemo?: boolean; state?: ReactNode; action?: ReactNode; tabs: { href: string; label: string; n?: number }[]; label: string }) {
  return (
    <div className="mat-band on-dark" style={mat ? matStyle(mat) : undefined}>
      <div className="wrap pt-[calc(var(--cm)*0.8)]">
        <div aria-hidden className="mat-grid mat-lines" />
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 pt-6 pb-5">
          <p className={cx("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1", person ? "font-marker text-[2.125rem] leading-none font-bold" : "text-2xl font-extrabold tracking-tight")}><span className="min-w-0 break-words">{name}</span>{isDemo && <span className="font-main text-base leading-none"><DemoTag /></span>}</p>
          {(state || action) && <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-control bg-mat">{state}{action}</div>}
        </div>
        <WorkTabs label={label} items={tabs} />
      </div>
    </div>
  );
}
