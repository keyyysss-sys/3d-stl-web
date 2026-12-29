import localFont from "next/font/local";

// Until these arrive, text is set in the stand-ins at the top of globals.css. scripts/make-fonts.py cut them: every page needs the first file of
// a face, and only a name with a rarer letter in it, say Łukasz or Nguyễn, brings in the second.

/**
 * National Park. Its letters were drawn from the path a router bit takes when it cuts a wooden sign, so every stroke is as
 * wide as the tool and ends round, the way a printed line does. The metrics are set here to centre capitals in buttons and rows.
 */
export const main = localFont({
  src: "./fonts/national-park.woff2", variable: "--face-main", weight: "400 800", display: "swap", adjustFontFallback: false,
  declarations: [{ prop: "ascent-override", value: "96%" }, { prop: "descent-override", value: "26%" }, { prop: "line-gap-override", value: "0%" }],
});
/** For anything longer than a line or two. */
export const text = localFont({
  src: "./fonts/source-serif.woff2", variable: "--face-text", weight: "400 700", display: "swap", adjustFontFallback: false,
});
/** A marker pen. Only ever used for somebody's name on their name tag, so only pages with a tag fetch it. */
export const marker = localFont({ src: "./fonts/marker.woff2", variable: "--face-marker", weight: "400 700", display: "swap", preload: false });
/** Stencilled drawing-office lettering. Used for sizes, on drawings and beside parts on the mat. */
export const drawing = localFont({ src: "./fonts/drawing.woff2", variable: "--face-drawing", display: "swap", preload: false });

export const mainMore = localFont({
  src: "./fonts/national-park-more.woff2", variable: "--face-main-more", weight: "400 800", display: "swap", preload: false, adjustFontFallback: false,
  declarations: [
    { prop: "unicode-range", value: "U+100-148, U+14A-17E, U+18F, U+192, U+1A0-1A1, U+1AF-1B0, U+1C4-1CC, U+1E6-1E7, U+1EA-1EB, U+1FA-21B, U+22A-22D, U+230-233, U+237, U+1E80-1E85, U+1E9E, U+1EA0-1EF9, U+2190, U+2192" },
    { prop: "ascent-override", value: "96%" }, { prop: "descent-override", value: "26%" }, { prop: "line-gap-override", value: "0%" },
  ],
});
export const textMore = localFont({
  src: "./fonts/source-serif-more.woff2", variable: "--face-text-more", weight: "400 700", display: "swap", preload: false, adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+131, U+152-153, U+2BB-2BC, U+2C6, U+2DA, U+2DC, U+300-301, U+303-304, U+308-309, U+323, U+329, U+2002, U+2009, U+200B, U+2044, U+2191, U+2193, U+2215" }],
});
export const markerMore = localFont({
  src: "./fonts/marker-more.woff2", variable: "--face-marker-more", weight: "400 700", display: "swap", preload: false, adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+100-148, U+14A-17E, U+18F, U+192, U+1A0-1A1, U+1AF-1B0, U+1C4-1CE, U+1D3-1D4, U+1E6-1E7, U+1EA-1EB, U+1FA-21B, U+22A-22D, U+230-233, U+237, U+1E80-1E85, U+1E9E, U+1EA0-1EF9" }],
});
