import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/** A mat as big as the page, for the few pages that hold a single sheet of paper. */
export function MatPage({ children }: { children: ReactNode }) {
  return (
    <div className="mat-band flex flex-1 flex-col">
      <div className="wrap flex-1 px-3! py-10 sm:px-4! md:py-20"><div aria-hidden className="mat-grid mat-lines" />{children}</div>
    </div>
  );
}
export const sheetOfPaper = "lying mx-auto rounded-picture bg-paper p-6 text-ink sm:p-9";

/** One task on one sheet of paper: signing in, paying, confirming. Nothing else competes for attention. */
export function Gate({ title, children, wide }: { title: ReactNode; children: ReactNode; wide?: boolean }) {
  return <MatPage><div className={cx(sheetOfPaper, wide ? "max-w-2xl" : "max-w-lg")}><h1 className="text-2xl">{title}</h1>{children}</div></MatPage>;
}
