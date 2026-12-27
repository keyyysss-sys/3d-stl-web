/**
 * The pictures the site lays on a cutting mat: our designs seen from straight above, on nothing. Give it the folder
 * `render.py --above` wrote, one PNG and one JSON for each design:
 *
 *   node scripts/originals/tops.mjs <folder>
 *
 * Sizes are in millimetres, so a part can be laid down at its true size on whatever a centimetre is there.
 */
import fs from "node:fs";
import sharp from "sharp";

const dir = process.argv[2], sizes = {};
if (!dir) { console.error("Which folder?"); process.exit(1); }
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
  const slug = f.slice(0, -5);
  await sharp(`${dir}/${slug}.png`).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(`public/renders/top-${slug}.webp`);
  sizes[slug] = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"));
}
fs.writeFileSync("src/lib/tops.json", `{\n${Object.entries(sizes).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
console.log(`${Object.keys(sizes).length} designs`);
