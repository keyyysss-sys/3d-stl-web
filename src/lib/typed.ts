/** What people type into an address or a form can be anything, so it is tidied here before we use it. */

/** Postgres refuses text with the character NUL in it. Nobody can type one by accident, so it goes. */
export const noNul = (s: string) => s.replaceAll("\0", "");

/** The code of an order or a brief. */
export const codeOf = (s: string) => noNul(s).toUpperCase();

/** A whole number between two limits, such as a page. Anything that is not a number counts as the lowest. */
export const whole = (v: string | null, least: number, most: number) => Math.min(most, Math.max(least, Math.trunc(Number(v)) || least));
