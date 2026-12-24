import { cx } from "@/lib/cx";
import { date } from "@/lib/format";

export type Step = { label: string; at?: Date | null; state: "done" | "now" | "next" };

/** Where something is up to, drawn like stops on a line. Phones get the line and the name of the current stop. */
export function Steps({ steps, className }: { steps: Step[]; className?: string }) {
  const now = steps.findIndex((s) => s.state === "now"), here = now === -1 ? steps.findLastIndex((s) => s.state === "done") : now;
  return (
    <div className={className}>
      <ol className="flex sm:grid sm:auto-cols-fr sm:grid-flow-col">
        {steps.map((s, i) => (
          <li key={i} aria-current={s.state === "now" ? "step" : undefined} className="relative flex-1 last:flex-none sm:pr-3">
            {i < steps.length - 1 && <span aria-hidden className={cx("absolute top-[7px] right-0 left-2 h-1 sm:top-[9px] sm:left-3", s.state === "done" ? "bg-ink" : "bg-line")} />}
            <span aria-hidden className={cx("relative block size-[18px] rounded-full border-4 sm:size-[22px]", s.state === "next" ? "border-line bg-paper" : "border-ink", s.state === "done" && "bg-ink", s.state === "now" && "bg-paper outline-4 outline-ink/15")} />
            <span className="max-sm:sr-only sm:mt-2.5 sm:block"><span className={cx("block leading-tight", s.state === "now" ? "font-extrabold" : s.state === "done" ? "font-bold" : "text-ash")}>{s.label}<span className="sr-only">{s.state === "done" ? ", done" : s.state === "now" ? ", now" : ", still to come"}</span></span>{s.at && <span className="figures mt-0.5 block text-xs text-ash">{date(s.at)}</span>}</span>
          </li>
        ))}
      </ol>
      <p aria-hidden className="mt-3 flex justify-between gap-4 sm:hidden"><b>{steps[here]?.label}</b><span className="figures text-ash">{here + 1} of {steps.length}</span></p>
    </div>
  );
}
