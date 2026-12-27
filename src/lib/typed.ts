/** What people type into an address or a form can be anything, so it is tidied here before we use it. */

/** Postgres refuses text with the character NUL in it. Nobody can type one by accident, so it goes. */
export const noNul = (s: string) => s.replaceAll("\0", "");

/** On one line, without the characters that end a line. A title goes into the subject of an email, where they do not belong. */
export const oneLine = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").replace(/ {2,}/g, " ").trim();

/** The same words with nothing in them that a mail program turns into a link. */
export const withoutLinks = (s: string) => s.replace(/\b[a-z][a-z0-9+.-]*:\/\//gi, "").replace(/([\p{L}\p{N}_-])[.\u3002](?=(?:[\p{L}\p{N}_-]+[.\u3002])*\p{L}{2,}(?![\p{L}\p{N}]))/gu, "$1 ");

/** The code of an order or a brief. */
export const codeOf = (s: string) => noNul(s).toUpperCase();

/** A whole number between two limits, such as a page. Anything that is not a number counts as the lowest. */
export const whole = (v: string | null, least: number, most: number) => Math.min(most, Math.max(least, Math.trunc(Number(v)) || least));
