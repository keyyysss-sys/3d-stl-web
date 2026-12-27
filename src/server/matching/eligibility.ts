/** What the part needs. */
export type Need = {
  size: readonly [number, number, number];
  materialId: string;
  /** The slicer may lay the part on another side. */
  autoOrient: boolean;
};

export type MaterialRule = { needsEnclosure: boolean; needsFiltration: boolean; needsHardenedNozzle: boolean };

export type PrinterFacts = {
  usable: readonly [number, number, number];
  support: "stock" | "needs_upgrade" | "not_supported" | null;
  requirement: string | null;
  nozzleHardened: boolean;
  hasEnclosure: boolean;
  hasFiltration: boolean;
  stocked: boolean;
};

export type Verdict = { ok: true } | { ok: false; code: "size" | "material" | "stock" | "equipment"; why: string };

/** Clearance so a part that measures exactly the bed size is not promised. */
export const MARGIN_MM = 2;

export function fits(size: readonly number[], usable: readonly number[], autoOrient: boolean): boolean {
  const [X, Y, Z] = usable.map((v) => v - MARGIN_MM);
  const lies = ([x, y, z]: readonly number[]) => z <= Z && ((x <= X && y <= Y) || (x <= Y && y <= X));
  const [a, b, c] = size;
  return lies([a, b, c]) || (autoOrient && (lies([b, c, a]) || lies([a, c, b])));
}

/** The single rule for "can this printer make this part". Used for quotes, listings and reassignment alike. */
export function canPrint(need: Need, rule: MaterialRule, p: PrinterFacts): Verdict {
  if (!fits(need.size, p.usable, need.autoOrient)) return { ok: false, code: "size", why: "The part is larger than this printer's build area." };
  if (p.support === null || p.support === "not_supported") return { ok: false, code: "material", why: p.requirement ?? "The manufacturer does not list this material for this printer." };
  if (!p.stocked) return { ok: false, code: "stock", why: "The owner does not have this material in stock." };
  if (rule.needsHardenedNozzle && !p.nozzleHardened) return { ok: false, code: "equipment", why: "This material wears out ordinary nozzles and this printer has not been upgraded." };
  if (rule.needsEnclosure && !p.hasEnclosure) return { ok: false, code: "equipment", why: "This material needs an enclosed printer." };
  if (rule.needsFiltration && !p.hasFiltration) return { ok: false, code: "equipment", why: "This material gives off fumes and needs a filtered or vented printer." };
  return { ok: true };
}
