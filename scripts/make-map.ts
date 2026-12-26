/**
 * Draws Australia as a field of dots, one for every suburb and town in the reference list. Makers are then
 * placed on top by the same projection, in src/ui/map.tsx.
 */
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { MAP, project } from "../src/lib/map";

const W = 1600, H = Math.round(W / MAP.ratio);
const dots = readFileSync("db/reference/localities.tsv", "utf8").split("\n").filter((l) => l && !l.startsWith("#")).flatMap((l) => {
  const [, , , lat, lng] = l.split("\t");
  const p = project(Number(lat), Number(lng));
  return p ? [`<circle cx="${(p.x * W).toFixed(1)}" cy="${(p.y * H).toFixed(1)}" r="2.1"/>`] : [];
});
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${dots.join("")}</svg>`), { limitInputPixels: false }).png({ palette: true, colours: 16, compressionLevel: 9 }).toFile("public/img/australia.png");
console.log(`${dots.length} places drawn at ${W} by ${H}.`);
