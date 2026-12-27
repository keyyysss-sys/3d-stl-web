import sharp from "sharp";
import { Refused } from "../errors";

/** No phone or camera people use makes bigger ones. */
const MOST_PIXELS = 80_000_000;
/** An AVIF or HEIC has to be unpacked as a whole, at about 18 bytes for each pixel, and 80 million of them fit in a file of 3 KB. */
const MOST_PIXELS_HEIF = 16_000_000;

/** What a picture really is, from its first bytes. Its name proves nothing, and a drawing in SVG is a program to be run, not a photo. */
function kindOf(d: Buffer): "jpeg" | "png" | "webp" | "heif" | null {
  const at = (from: number, to: number) => d.toString("latin1", from, to);
  if (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) return "jpeg";
  if (at(0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (at(0, 4) === "RIFF" && at(8, 12) === "WEBP") return "webp";
  return at(4, 8) === "ftyp" ? "heif" : null;
}

/** How many pictures are unpacked at once. A small file can hold a huge one, so what counts is what it unpacks to. */
const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];
let turn = 0;
function inTurn<T>(look: () => Promise<T>): Promise<T> {
  const lane = turn++ % lanes.length, mine = lanes[lane].then(look);
  lanes[lane] = mine.catch(() => {});
  return mine;
}

/** Makes a clean copy of a photo. Drops the GPS position phones put in, and anything hidden in the file. */
export async function cleanPhoto(data: Buffer): Promise<Buffer> {
  const kind = kindOf(data), unreadable = new Refused("We could not open that photo. Try saving it as a JPEG first.");
  if (!kind) throw unreadable;
  const open = { limitInputPixels: kind === "heif" ? MOST_PIXELS_HEIF : MOST_PIXELS };
  // This reads the first part of the file only, so it costs nothing to ask.
  const { width, height } = await sharp(data, { limitInputPixels: false }).metadata().catch(() => { throw unreadable; });
  const pixels = width * height;
  if (pixels > open.limitInputPixels) throw new Refused(kind === "heif" ? "That photo is too large to open. Save it as a JPEG and add that." : "That photo has too many pixels. Save a smaller copy and add that.");
  const work = () => sharp(data, open).timeout({ seconds: 30 }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer().catch(() => { throw unreadable; });
  return kind === "heif" || pixels > 16_000_000 ? inTurn(work) : work();
}
