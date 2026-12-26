/** Allowances for a box and padding, added to what the slicer says the parts weigh. */
export const PACKING = { grams: 120, paddingMm: 20 } as const;

export type Parcel = { grams: number; lengthMm: number; widthMm: number; heightMm: number };
type Box = [number, number, number];

const longestFirst = (b: Box) => [...b].sort((x, y) => y - x) as Box;
/** A long thin box costs more to post than a squat one of the same volume, so length counts first. */
const awkward = (b: Box) => Math.max(...b) * 1e6 + b[0] * b[1] * b[2] * 1e-3;
const best = (boxes: Box[]) => boxes.reduce((a, b) => (awkward(b) < awkward(a) ? b : a));

/** Smallest sensible block for n copies, found by trying every grid. */
function blockOf(size: readonly [number, number, number], copies: number): Box {
  const grids: Box[] = [];
  for (let a = 1; a <= copies; a++) for (let b = 1; b <= Math.ceil(copies / a); b++) grids.push([size[0] * a, size[1] * b, size[2] * Math.ceil(copies / (a * b))]);
  return longestFirst(best(grids));
}

/** Puts one block against another, on whichever side leaves the least awkward box. */
const beside = (a: Box, b: Box): Box => longestFirst(best([0, 1, 2].map((side) => a.map((v, i) => (i === side ? v + b[i] : Math.max(v, b[i]))) as Box)));

/** One box for everything that goes in it. */
export function parcelFor(parts: { size: readonly [number, number, number]; grams: number; copies: number }[]): Parcel {
  const blocks = parts.map((p) => blockOf(p.size, p.copies)).sort((a, b) => awkward(b) - awkward(a));
  const [lengthMm, widthMm, heightMm] = blocks.reduce(beside).map((v) => Math.ceil(v + PACKING.paddingMm * 2));
  return { grams: Math.ceil(parts.reduce((g, p) => g + p.grams * p.copies, 0) + PACKING.grams), lengthMm, widthMm, heightMm };
}
