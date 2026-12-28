/** What people type into an address or a form can be anything, so it is tidied here before we use it. */

/** Postgres refuses text with the character NUL in it. Nobody can type one by accident, so it goes. */
export const noNul = (s: string) => s.replaceAll("\0", "");

/**
 * Characters nobody sees: some turn the text after them around, and the rest are blanks of no width. They only help to make one
 * name or link look like another. The joiners that some languages and emoji need stay.
 */
export const withoutHidden = (s: string) => s.replace(/[\u00ad\u034f\u061c\u115f\u1160\u180e\u200b\u202a-\u202e\u2060-\u2064\u2066-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb]/gu, "");

/** Letters of other alphabets that look like ours. */
const TWINS: Record<string, string> = {
  а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i", ј: "j", ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", һ: "h", ӏ: "l", ғ: "f",
  α: "a", ε: "e", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", ϝ: "f",
};
const SHAPES: Record<string, string> = { ...TWINS, ƒ: "f", ł: "l", ŧ: "t", ƚ: "l", ɩ: "l", ı: "i", ø: "o", ɛ: "e", ǝ: "e", "0": "o", "1": "l", "3": "e", "5": "s", "7": "t", "|": "l", "!": "l", "€": "e", "£": "f", "@": "a", $: "s" };

/** The words of a name by what they look like: "FettIe", "Fеttle" and "FÉTTLE" all come out as "fettle". */
const shape = (s: string) => withoutHidden(s).normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").replace(/I/g, "l").toLowerCase().split(/\s+/)
  .map((w) => [...w].map((c) => SHAPES[c] ?? c).join("").replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);

/** Whether a name could be taken for this one, however it is spelled or spaced. "Jeff Ettle" is a person, and not Fettle. */
export function passesFor(name: string, ours: string): boolean {
  const words = shape(name), all = words.join(""), us = shape(ours).join("");
  const starts = new Set<number>([0]);
  let end = 0;
  const ends = words.map((w) => { const from = end; starts.add(from); end += w.length; return [from, end] as const; });
  for (let i = all.indexOf(us); i >= 0; i = all.indexOf(us, i + 1)) if (starts.has(i) || ends.some(([a, b]) => i >= a && i + us.length <= b)) return true;
  return false;
}

/** Whether two names look the same to somebody who reads quickly. An i in capitals looks like an l, so here they count as one letter. */
export const looksTheSame = (a: string, b: string) => {
  const [x, y] = [a, b].map((s) => shape(s).join("").replace(/l/g, "i"));
  return x === y;
};

/** A word written partly in ours and partly in letters of another alphabet that look like ours. Nobody writes that way who does not want to be mistaken for somebody else. */
export const mixesAlphabets = (s: string) => s.normalize("NFC").split(/[^\p{L}\p{M}]+/u).some((w) => /\p{Script=Latin}/u.test(w) && [...w.toLowerCase()].some((c) => c in TWINS));

/** On one line, without the characters that end a line. A title goes into the subject of an email, where they do not belong. */
export const oneLine = (s: string) => withoutHidden(s).replace(/[\p{Cc}\u2028\u2029]+/gu, " ").replace(/ {2,}/g, " ").trim();

/** The same words with nothing in them that a mail program turns into a link. */
export const withoutLinks = (s: string) => s.replace(/\b[a-z][a-z0-9+.-]*:\/\//gi, "").replace(/([\p{L}\p{N}_-])[.\u3002](?=(?:[\p{L}\p{N}_-]+[.\u3002])*\p{L}{2,}(?![\p{L}\p{N}]))/gu, "$1 ");

/** The code of an order or a brief. */
export const codeOf = (s: string) => noNul(s).toUpperCase();

/** A whole number between two limits, such as a page. Anything that is not a number counts as the lowest. */
export const whole = (v: string | null, least: number, most: number) => Math.min(most, Math.max(least, Math.trunc(Number(v)) || least));
