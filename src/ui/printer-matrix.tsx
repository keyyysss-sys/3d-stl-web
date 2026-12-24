import { cx } from "@/lib/cx";
import type { ModelChoice } from "@/server/orders/maker-view";
import { plain } from "./words";

type Fit = "ready" | "extra" | null;
/** Whether a printer takes a plastic straight out of the box, or only once something is added to it. */
export function fits(m: ModelChoice, materialId: string): Fit {
  const x = m.materials.find((y) => y.id === materialId);
  if (!x) return null;
  return (x.needsHardened && !m.stockNozzleHardened) || (x.needsEnclosure && m.enclosure !== "enclosed") || (x.needsFiltration && m.filtration !== "carbon") ? "extra" : "ready";
}

const Mark = ({ fit }: { fit: Fit }) => fit ? <span aria-hidden className={cx("mx-auto block size-3.5 rounded-full border-2 border-ink", fit === "ready" && "bg-ink")} /> : <span aria-hidden className="mx-auto block h-0.5 w-2.5 bg-line" />;

/** Every printer we list against every plastic, in one look. */
export function PrinterMatrix({ models, className }: { models: ModelChoice[]; className?: string }) {
  const all = [...new Map(models.flatMap((m) => m.materials).map((x) => [x.id, x.name]))];
  return (
    <div className={className}>
      <ul className="border-t-2 border-ink sm:hidden">
        {models.map((m) => {
          const names = (fit: Fit) => m.materials.filter((x) => fits(m, x.id) === fit).map((x) => plain(x.name)).join(", ");
          return <li key={m.id} className="border-b border-line py-3.5"><h3 className="text-base">{m.name}</h3><p className="figures text-sm text-ash">{m.usable.join(" × ")} mm</p><p className="mt-1.5 text-sm">{names("ready")}</p>{names("extra") && <p className="mt-0.5 text-sm text-ash">With something added: {names("extra")}</p>}</li>;
        })}
      </ul>
      <div className="relative hidden sm:block overflow-x-auto" tabIndex={0} role="group" aria-label="Printers and plastics, scrolls sideways">
        <table className="w-full min-w-[46rem] text-sm">
          <caption className="sr-only">Which plastics each printer can take</caption>
          <thead><tr className="border-b-2 border-ink"><th className="sticky left-0 bg-paper py-2.5 pr-4 align-bottom">Printer</th><th className="py-2.5 pr-4 align-bottom">Largest piece</th>{all.map(([id, name]) => <th key={id} className="px-1.5 py-2.5 text-center! align-bottom">{plain(name)}</th>)}</tr></thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.id} className="border-b border-line">
                <th scope="row" className="sticky left-0 bg-paper py-3 pr-4 whitespace-nowrap">{m.name}</th>
                <td className="figures py-3 pr-4 whitespace-nowrap">{m.usable.join(" × ")} mm</td>
                {all.map(([id]) => { const fit = fits(m, id); return <td key={id} className="px-1.5 py-3 text-center"><Mark fit={fit} /><span className="sr-only">{fit === "ready" ? "As it comes" : fit === "extra" ? "With something added" : "Not listed"}</span></td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-4 hidden flex-wrap gap-x-7 gap-y-1.5 text-sm sm:flex">
        {([["ready", "As it comes"], ["extra", "With something added, like a hardened nozzle, a cabinet or a vent"], [null, "Not listed by the manufacturer"]] as [Fit, string][]).map(([fit, label]) => <li key={label} className="flex items-center gap-2.5"><span className="w-3.5 shrink-0"><Mark fit={fit} /></span>{label}</li>)}
      </ul>
    </div>
  );
}
