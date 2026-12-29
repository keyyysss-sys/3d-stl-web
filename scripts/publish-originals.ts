/**
 * Lists the designs drawn for this marketplace. Each one is built, checked by the same analysis a
 * customer's upload gets, and queued for slicing. Safe to run on every deploy: unchanged designs are skipped.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { BRAND } from "../src/config";
import { intoText } from "../src/lib/hobbies";
import { searchText } from "../src/server/catalogue/service";
import { sliceAhead } from "../src/server/catalogue/prices";
import { closeDb, db, schema } from "../src/server/db";
import { storeDerived } from "../src/server/files/service";
import { analyseFile } from "../src/server/mesh/service";
import { ORIGINALS } from "./originals/models";
import { toStl } from "./originals/shapes";

const { designs: D, modelAnalyses: A } = schema;

/** The background shade the picture was really drawn with, so the page behind it matches at the edges. */
async function shade(path: string): Promise<string> {
  const { data } = await sharp(path).extract({ left: 0, top: 0, width: 24, height: 24 }).resize(1, 1).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return `#${[...data].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

let added = 0, changed = 0;
for (const [i, o] of ORIGINALS.entries()) {
  const stl = toStl(o.build(), o.slug);
  const sha = createHash("sha256").update(stl).digest("hex");
  const [now] = await db.select().from(D).where(and(eq(D.sourceId, "originals"), eq(D.sourceRef, o.slug)));
  let modelFileId = now?.modelFileId ?? null;
  if (!modelFileId || now.contentSha !== sha) {
    const file = await storeDerived({ data: stl, filename: `${o.slug}.stl`, contentType: "model/stl", purpose: "model" });
    await db.insert(A).values({ fileId: file.id, format: "stl" });
    await analyseFile(file.id);
    const [a] = await db.select().from(A).where(eq(A.fileId, file.id));
    if (a.status !== "ready" || a.issues.some((x) => x.severity === "blocking")) throw new Error(`${o.slug} did not pass its checks: ${a.error ?? a.issues.map((x) => x.message).join(" ")}`);
    modelFileId = file.id;
    if (now) changed++;
  }
  const image = `/renders/${o.slug}.webp`, drawn = existsSync(`public${image}`);
  const values = {
    title: o.title, summary: o.summary, description: o.description, creatorName: `${BRAND.name} originals`, categoryId: o.categoryId, into: o.into ?? [], licenceId: "original", modelFileId, contentSha: sha, tint: drawn ? await shade(`public${image}`) : o.field,
    imagePath: drawn ? image : null, imageNote: "Drawn from the slicer's own toolpath for this file. Not a photo: we have not printed this one yet.", shownColour: o.filament,
    defaultMaterialId: o.materialId, defaultStrength: o.strength, needsSupports: false,
    search: searchText({ title: o.title, summary: o.summary, description: o.description, creatorName: "" }, `${o.keywords} ${intoText(o.into ?? [])}`),
  };
  // Whether it is listed, and where on the homepage, is up to staff from then on. A release must not undo what they did.
  if (now) await db.update(D).set(values).where(eq(D.id, now.id));
  else {
    await db.insert(D).values({ ...values, status: "published", featuredRank: o.featured ?? null, slug: o.slug, sourceId: "originals", sourceRef: o.slug, publishedAt: new Date(Date.now() - i * 60_000) });
    added++;
  }
}
const queued = await sliceAhead(500);
console.log(`Originals: ${ORIGINALS.length} listed, ${added} new, ${changed} with a new file. ${queued} slicer runs queued or already waiting.`);
await closeDb();
