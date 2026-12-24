/** Allowances for a box and padding, added to what the slicer says the part weighs. */
export const PACKING = { grams: 120, paddingMm: 20 } as const;

export type Parcel = { grams: number; lengthMm: number; widthMm: number; heightMm: number };

/** Smallest sensible box for n copies, found by trying every grid and keeping the least awkward one. */
export function parcelFor(size: readonly [number, number, number], gramsEach: number, quantity: number): Parcel {
  let best: [number, number, number] | null = null;
  let score = Infinity;
  for (let a = 1; a <= quantity; a++) {
    for (let b = 1; b <= Math.ceil(quantity / a); b++) {
      const c = Math.ceil(quantity / (a * b));
      const box: [number, number, number] = [size[0] * a, size[1] * b, size[2] * c];
      const s = Math.max(...box) * 1e6 + box[0] * box[1] * box[2] * 1e-3;
      if (s < score) [best, score] = [box, s];
    }
  }
  const [lengthMm, widthMm, heightMm] = best!.map((v) => Math.ceil(v + PACKING.paddingMm * 2)).sort((x, y) => y - x);
  return { grams: Math.ceil(gramsEach * quantity + PACKING.grams), lengthMm, widthMm, heightMm };
}
