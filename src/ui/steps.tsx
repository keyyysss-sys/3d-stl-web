import { cx } from "@/lib/cx";
import { date } from "@/lib/format";

export type Step = { label: string; at?: Date | null; state: "done" | "now" | "next" };

/** Where something is up to, drawn like stops on a line. */
export function Steps({ steps, className }: { steps: Step[]; className?: string }) {
  return (
    <ol className={cx("grid gap-0 sm:auto-cols-fr sm:grid-flow-col", className)}>
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "now" ? "step" : undefined} className="relative flex gap-4 pb-5 last:pb-0 sm:block sm:pr-3 sm:pb-0">
          {i < steps.length - 1 && <span aria-hidden className={cx("absolute top-3 bottom-[-0.75rem] left-[9px] w-1 sm:top-[9px] sm:right-0 sm:bottom-auto sm:left-3 sm:h-1 sm:w-auto", s.state === "done" ? "bg-ink" : "bg-line")} />}
          <span aria-hidden className={cx("relative mt-0.5 block size-[22px] shrink-0 rounded-full border-4 sm:mt-0", s.state === "next" ? "border-line bg-paper" : "border-ink", s.state === "done" && "bg-ink", s.state === "now" && "bg-paper outline-4 outline-ink/15")} />
          <span className="sm:mt-2.5 sm:block"><span className={cx("block leading-tight", s.state === "now" ? "font-extrabold" : s.state === "done" ? "font-bold" : "text-ash")}>{s.label}<span className="sr-only">{s.state === "done" ? ", done" : s.state === "now" ? ", now" : ", still to come"}</span></span>{s.at && <span className="figures mt-0.5 block text-xs text-ash">{date(s.at)}</span>}</span>
        </li>
      ))}
    </ol>
  );
}
