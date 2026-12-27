import Link from "@/ui/link";
import { cx } from "@/lib/cx";

export type SetupStep = { id: string; label: string; done: boolean; note?: string; open: boolean };

/** Where someone is in joining, and what they can go back to. */
export function SetupNav({ base, steps, at }: { base: string; steps: SetupStep[]; at: string }) {
  const n = steps.findIndex((s) => s.id === at) + 1;
  return (
    <nav aria-label="Set-up steps">
      <p className="figures mb-2.5 text-sm font-bold md:hidden">Step {n} of {steps.length}</p>
      <ol className="grid grid-flow-col gap-1.5 md:grid-flow-row md:gap-0 md:border-t-2 md:border-ink">
        {steps.map((s, i) => {
          const here = s.id === at;
          const body = (
            <>
              <span aria-hidden className={cx("figures hidden size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-extrabold md:grid", here || s.done ? "border-ink bg-ink text-paper" : "border-mist text-ash")}>{s.done && !here ? <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m3 8.5 3.2 3L13 4.5" /></svg> : i + 1}</span>
              <span className="sr-only md:not-sr-only"><span className={cx("block leading-tight", here && "font-extrabold")}>{s.label}</span>{s.note && <span className="block text-sm text-ash">{s.note}</span>}{s.done && <span className="sr-only"> (done)</span>}</span>
            </>
          );
          const look = cx("flex items-center gap-3 max-md:h-2 max-md:rounded-full md:border-b md:border-line md:py-3.5", here ? "max-md:bg-ink" : s.done ? "max-md:bg-mist" : "max-md:bg-bed");
          return <li key={s.id}>{s.open && !here ? <Link href={`${base}?step=${s.id}`} className={cx(look, "md:hover:underline")}>{body}</Link> : <div aria-current={here ? "step" : undefined} className={cx(look, !here && "text-ash")}>{body}</div>}</li>;
        })}
      </ol>
    </nav>
  );
}
