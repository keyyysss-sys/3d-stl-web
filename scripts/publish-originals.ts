/**
 * Lists the designs drawn for this marketplace. Each one is built, checked by the same analysis a
 * customer's upload gets, and queued for slicing. Safe to run on every deploy: unchanged designs are skipped.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { BRAND } from "../src/config";
import { searchText } from "../src/server/catalogue/service";
import { sliceAhead } from "../src/server/catalogue/prices";
import { closeDb, db, schema } from "../src/server/db";
import { storeDerived } from "../src/server/files/service";
import { analyseFile } from "../src/server/mesh/service";
import { ORIGINALS } from "./originals/models";
import { toStl } from "./originals/shapes";

const { designs: D, modelAnalyses: A } = schema;
let added = 0, changed = 0;
for (const [i, o] of ORIGINALS.entries()) {
  const stl = toStl(o.build(), o.slug);
  const sha = createHash("sha256").update(stl).digest("hex");
  const [now] = await db.select().from(D).where(and(eq(D.sourceId, "originals"), eq(D.sourceRef, o.slug)));
  let modelFileId = now?.modelFileId ?? null;
  if (!modelFileId || now.contentSha !== sha) {
    const file = await storeDerived({ data: stl, filename: `${o.slug}.stl`, contentType: "model/stl", purpose: "model", isPublic: true });
    await db.insert(A).values({ fileId: file.id, format: "stl" });
    await analyseFile(file.id);
    const [a] = await db.select().from(A).where(eq(A.fileId, file.id));
    if (a.status !== "ready" || a.issues.some((x) => x.severity === "blocking")) throw new Error(`${o.slug} did not pass its checks: ${a.error ?? a.issues.map((x) => x.message).join(" ")}`);
    if (a.meshFileId) await db.update(schema.files).set({ isPublic: true }).where(eq(schema.files.id, a.meshFileId));
    modelFileId = file.id;
    if (now) changed++;
  }
  const image = `/renders/${o.slug}.webp`;
  const values = {
    title: o.title, summary: o.summary, description: o.description, creatorName: `${BRAND.name} originals`, categoryId: o.categoryId, licenceId: "original", modelFileId, contentSha: sha, tint: o.field,
    imagePath: existsSync(`public${image}`) ? image : null, imageNote: "Drawn from the slicer's own toolpath for this file. Not a photo.",
    defaultMaterialId: o.materialId, defaultStrength: o.strength, needsSupports: false, featuredRank: o.featured ?? null, status: "published" as const,
    search: searchText({ title: o.title, summary: o.summary, description: o.description, creatorName: "" }, o.keywords),
  };
  if (now) await db.update(D).set(values).where(eq(D.id, now.id));
  else {
    await db.insert(D).values({ ...values, slug: o.slug, sourceId: "originals", sourceRef: o.slug, publishedAt: new Date(Date.now() - i * 60_000) });
    added++;
  }
}
const queued = await sliceAhead(500);
console.log(`Originals: ${ORIGINALS.length} listed, ${added} new, ${changed} with a new file. ${queued} slicer runs queued or already waiting.`);
await closeDb();
