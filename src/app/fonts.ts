import localFont from "next/font/local";

/**
 * Overpass descends from the lettering on highway signs. Its built-in line box sits high, so the
 * metrics are set here to centre capitals inside buttons and rows.
 */
export const sign = localFont({
  src: "./fonts/overpass.woff2", variable: "--face-sign", weight: "100 900", display: "swap",
  declarations: [{ prop: "ascent-override", value: "96%" }, { prop: "descent-override", value: "26%" }, { prop: "line-gap-override", value: "0%" }],
});
/** For anything longer than a line or two. */
export const text = localFont({
  src: [{ path: "./fonts/source-serif.woff2", style: "normal", weight: "200 900" }, { path: "./fonts/source-serif-italic.woff2", style: "italic", weight: "200 900" }],
  variable: "--face-text", display: "swap",
});
/** Stencilled drawing-office lettering. Used only for dimensions on drawings. */
export const drawing = localFont({ src: "./fonts/drawing.woff2", variable: "--face-drawing", display: "swap", preload: false });
