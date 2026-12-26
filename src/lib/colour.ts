const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** How different two colours look, from 0 (the same) to about 765. The "redmean" approximation. */
export function apart(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b), r = (r1 + r2) / 2;
  return Math.sqrt((2 + r / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - r) / 256) * (b1 - b2) ** 2);
}
/** Close enough that nobody would say it came in the wrong colour. */
export const ALIKE = 150;

/** The stocked colour closest to the one in the picture, if any is close. */
export function closest<T extends { hex: string }>(stock: T[], hex: string): T | null {
  const best = stock.reduce<T | null>((b, c) => (!b || apart(c.hex, hex) < apart(b.hex, hex) ? c : b), null);
  return best && apart(best.hex, hex) <= ALIKE ? best : null;
}
