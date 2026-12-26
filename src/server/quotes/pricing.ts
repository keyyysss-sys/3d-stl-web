import type { PriceBreakdown } from "../db/schema";

export type Rates = { hourlyRateCents: number; setupFeeCents: number; minimumJobCents: number; pricePerKgCents: number };
export type ShippingChoice = { priceCents: number; label: string; source: PriceBreakdown["shippingSource"] };

type Common = { shipping: ShippingChoice; feeBps: number; gstRegistered: boolean };

/** Commission is taken on the work, not on postage, because the maker spends the postage. */
export function platformFee(itemsCents: number, feeBps: number): number {
  return Math.round((itemsCents * feeBps) / 10_000);
}

function finish(items: Omit<PriceBreakdown, "shippingCents" | "shippingLabel" | "shippingSource" | "totalCents" | "platformFeeCents" | "earningsCents" | "gstIncludedCents">, c: Common): PriceBreakdown {
  const totalCents = items.itemsCents + c.shipping.priceCents;
  const platformFeeCents = platformFee(items.itemsCents, c.feeBps);
  return {
    ...items,
    shippingCents: c.shipping.priceCents,
    shippingLabel: c.shipping.label,
    shippingSource: c.shipping.source,
    totalCents,
    platformFeeCents,
    earningsCents: totalCents - platformFeeCents,
    // Listed prices already include GST. This only reports how much of the total it is.
    gstIncludedCents: c.gstRegistered ? Math.round(totalCents / 11) : 0,
  };
}

/** Price from the slicer's own time and material. Each figure is rounded once, so the lines add up to the total. */
export function priceSliced(i: Common & { grams: number; printSeconds: number; quantity: number; rates: Rates }): PriceBreakdown {
  if (!(i.grams > 0) || !(i.printSeconds > 0)) throw new Error("A sliced price needs real print time and material");
  if (!Number.isInteger(i.quantity) || i.quantity < 1) throw new Error("Quantity must be a whole number from 1");
  const grams = i.grams * i.quantity;
  const printSeconds = i.printSeconds * i.quantity;
  const materialCents = Math.round((grams * i.rates.pricePerKgCents) / 1000);
  const machineCents = Math.round((printSeconds * i.rates.hourlyRateCents) / 3600);
  const setupCents = i.rates.setupFeeCents;
  const minimumTopUpCents = Math.max(0, i.rates.minimumJobCents - materialCents - machineCents - setupCents);
  const itemsCents = materialCents + machineCents + setupCents + minimumTopUpCents;
  return finish({ materialCents, machineCents, setupCents, minimumTopUpCents, itemsCents, grams: Math.round(grams * 100) / 100, printSeconds }, i);
}

/** A price a maker typed in after looking at the part. No print time is claimed for it. */
export function priceManual(i: Common & { itemsCents: number }): PriceBreakdown {
  return finish({ materialCents: 0, machineCents: 0, setupCents: 0, minimumTopUpCents: 0, itemsCents: i.itemsCents, grams: 0, printSeconds: 0 }, i);
}

/** The same print with different postage, for when it shares a parcel. The work and our commission do not change. */
export function withShipping(p: PriceBreakdown, shipping: ShippingChoice): PriceBreakdown {
  const totalCents = p.itemsCents + shipping.priceCents;
  return {
    ...p, shippingCents: shipping.priceCents, shippingLabel: shipping.label, shippingSource: shipping.source, totalCents, earningsCents: totalCents - p.platformFeeCents,
    gstIncludedCents: p.gstIncludedCents ? Math.round(totalCents / 11) : 0,
  };
}

/** What a customer would pay a maker for a job at these prices, and what is left after commission. Delivery is left out. */
export function whatYouKeep(run: { grams: number; printSeconds: number }, rates: Rates, feeBps: number, quantity = 1) {
  return priceSliced({ ...run, quantity, rates, feeBps, gstRegistered: false, shipping: { priceCents: 0, label: "", source: "collect" } });
}
