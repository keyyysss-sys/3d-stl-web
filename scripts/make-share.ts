/**
 * Makes the picture shown when somebody shares the site, its description, and the icon for a phone's home screen. Run it again after
 * changing the name or the line under it in src/config.ts:
 *
 *   python3 scripts/make-mat.py && npx tsx scripts/make-share.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { BRAND } from "../src/config";
import { matOf } from "../src/lib/mats";
import tops from "../src/lib/tops.json";

const data = (path: string, type: string) => `url("data:${type};base64,${readFileSync(path).toString("base64")}")`;
const CM = 30, { hex, print } = matOf("green");

/** Real parts from the library at one scale, by the centimetre their top left corner lies on. */
const PARTS: { slug: keyof typeof tops; say: string; x: number; y: number }[] = [
  { slug: "fluted-planter", say: "a planter", x: 25.4, y: 1.9 }, { slug: "star-knob-m8", say: "a star knob", x: 19.6, y: 14.4 },
  { slug: "spur-gear-24", say: "a gear", x: 32.4, y: 14.2 },
];
const parts = PARTS.map(({ slug, x, y }) => {
  const t = tops[slug], mm = (n: number) => `${(n / 10) * CM}px`;
  return `<i style="left:${x * CM}px;top:${y * CM}px"><b style='left:${mm(-t.left)};top:${mm(-t.top)};width:${mm(t.pictureWide)};height:${mm(t.pictureDeep)};background-image:${data(`public/renders/top-${slug}.webp`, "image/webp")}'></b><u style="top:${mm(t.deep)}">${Math.round(t.wide)} mm</u></i>`;
}).join("");

const share = `<!doctype html><style>
@font-face { font-family: main; src: ${data("src/app/fonts/national-park.woff2", "font/woff2")}; font-weight: 200 800; }
@font-face { font-family: drawing; src: ${data("src/app/fonts/drawing.woff2", "font/woff2")}; }
body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative; color: #fff; background: ${hex}; font-family: main; }
.lines { position: absolute; inset: 0; --a: rgb(${print} / 0.17); --b: rgb(${print} / 0.42); background:
  repeating-linear-gradient(90deg, transparent 0 ${CM * 5 - 1}px, var(--b) ${CM * 5 - 1}px ${CM * 5}px), repeating-linear-gradient(transparent 0 ${CM * 5 - 1}px, var(--b) ${CM * 5 - 1}px ${CM * 5}px),
  repeating-linear-gradient(90deg, transparent 0 ${CM - 1}px, var(--a) ${CM - 1}px ${CM}px), repeating-linear-gradient(transparent 0 ${CM - 1}px, var(--a) ${CM - 1}px ${CM}px); }
h1 { position: absolute; left: ${CM * 2}px; top: ${CM * 6}px; width: 660px; margin: 0; font-size: 92px; line-height: 0.98; font-weight: 800; letter-spacing: -0.02em; }
p { position: absolute; left: ${CM * 2}px; top: ${CM * 2}px; margin: 0; padding: 10px 18px 11px; border-radius: 9px; background: #fff; color: ${hex}; font-size: 34px; line-height: 1; font-weight: 800; letter-spacing: -0.02em; }
i { position: absolute; } b { position: absolute; background-size: 100% 100%; } u { position: absolute; left: -4px; margin-top: 6px; padding: 0 4px; background: ${hex}; color: rgb(${print}); font: 19px drawing; text-decoration: none; white-space: nowrap; }
</style><body><div class="lines"></div><p>${BRAND.name}</p><h1>${BRAND.tagline}</h1>${parts}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(share);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "src/app/opengraph-image.jpg", type: "jpeg", quality: 88 });
const names = PARTS.map((p) => p.say);
writeFileSync("src/app/opengraph-image.alt.txt", `${BRAND.name}: ${BRAND.tagline[0].toLowerCase()}${BRAND.tagline.slice(1)} Beside it, ${new Intl.ListFormat("en-AU").format(names)} lie on a green cutting mat marked in centimetres.`);

// Phones round the corners themselves, so theirs is a full square.
await page.setViewportSize({ width: 180, height: 180 });
await page.setContent(`<style>body{margin:0}svg{display:block;width:180px;height:180px}</style>${readFileSync("src/app/icon.svg", "utf8").replace(' rx="7"', "")}`);
await page.screenshot({ path: "src/app/apple-icon.png" });
await browser.close();
