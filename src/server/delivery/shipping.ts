import type { schema } from "../db";
import { auspostRates } from "./auspost";
import type { State } from "./calendar";
import type { Parcel } from "./parcel";

export type ShippingOption = {
  /** `maker:<rate id>`, `auspost:<service code>` or `collect`. */
  id: string;
  method: "ship" | "collect";
  label: string;
  priceCents: number;
  source: "maker" | "auspost" | "collect";
  transit: { min: number; max: number } | null;
};

type Rate = typeof schema.makerShippingRates.$inferSelect;
type From = { state: State; postcode: string; offersShipping: boolean; offersCollection: boolean; suburb: string };

/** Prices a maker has committed to, for parcels that fit their limits. */
export function makerOptions(rates: Rate[], from: From, parcel: Parcel, destState: State | null): ShippingOption[] {
  if (!from.offersShipping) return [];
  return rates
    .filter((r) => r.active && parcel.grams <= r.maxGrams && parcel.lengthMm <= r.maxLongestMm && (!r.sameStateOnly || destState === from.state))
    .map((r) => ({ id: `maker:${r.id}`, method: "ship" as const, label: r.label, priceCents: r.priceCents, source: "maker" as const, transit: { min: r.transitDaysMin, max: r.transitDaysMax } }));
}

export async function shippingOptions(rates: Rate[], from: From, parcel: Parcel, dest: { state: State; postcode: string } | null): Promise<ShippingOption[]> {
  const live = from.offersShipping && dest ? await auspostRates(from.postcode, dest.postcode, parcel) : [];
  const ship = [
    ...makerOptions(rates, from, parcel, dest?.state ?? null),
    ...live.map((s) => ({ id: `auspost:${s.code}`, method: "ship" as const, label: `Australia Post ${s.name}`, priceCents: s.priceCents, source: "auspost" as const, transit: s.transit })),
  ].sort((a, b) => a.priceCents - b.priceCents);
  const collect: ShippingOption[] = from.offersCollection ? [{ id: "collect", method: "collect", label: `Collect in ${from.suburb}`, priceCents: 0, source: "collect", transit: null }] : [];
  return [...ship, ...collect];
}
