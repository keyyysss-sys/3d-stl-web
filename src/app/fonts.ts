import localFont from "next/font/local";

// Until these arrive, text is set in the stand-ins at the top of globals.css.

/**
 * National Park. Its letters were drawn from the path a router bit takes when it cuts a wooden sign, so every stroke is as
 * wide as the tool and ends round, the way a printed line does. The metrics are set here to centre capitals in buttons and rows.
 */
export const main = localFont({
  src: "./fonts/national-park.woff2", variable: "--face-main", weight: "200 800", display: "swap", adjustFontFallback: false,
  declarations: [{ prop: "ascent-override", value: "96%" }, { prop: "descent-override", value: "26%" }, { prop: "line-gap-override", value: "0%" }],
});
/** For anything longer than a line or two. */
export const text = localFont({
  src: [{ path: "./fonts/source-serif.woff2", style: "normal", weight: "200 900" }, { path: "./fonts/source-serif-italic.woff2", style: "italic", weight: "200 900" }],
  variable: "--face-text", display: "swap", adjustFontFallback: false,
});
/** A marker pen. Only ever used for somebody's name on their name tag. */
export const marker = localFont({ src: "./fonts/marker.woff2", variable: "--face-marker", display: "swap" });
/** Stencilled drawing-office lettering. Used for sizes, on drawings and beside parts on the mat. */
export const drawing = localFont({ src: "./fonts/drawing.woff2", variable: "--face-drawing", display: "swap", preload: false });
