import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/** One task on one plate: signing in, paying, confirming. Nothing else competes for attention. */
export function Gate({ title, children, wide }: { title: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex-1 bg-bed px-3 py-10 sm:px-4 md:py-20">
      <div className={cx("sign mx-auto p-6 sm:p-9", wide ? "max-w-2xl" : "max-w-lg")}>
        <h1 className="text-2xl">{title}</h1>
        {children}
      </div>
    </div>
  );
}
