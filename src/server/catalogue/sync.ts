import { describeError } from "../../lib/describe-error";
import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "../db";
import { startAnalysis, storeDerived } from "../files/service";
import { freeSlug } from "../people/makers";
import { nasaAdapter } from "./nasa";
import { findDuplicate, searchText } from "./service";

export type SourceItem = {
  ref: string; revision: string; title: string; summary: string; creatorName: string; creatorUrl: string | null; sourceUrl: string; licenceId: string; categoryId: string;
  modelUrl: string; modelName: string; imageUrl: string | null; imageNote: string; /** Background for the picture. */ tint: string;
};

/** What a permitted outside source has to provide. Add one here and to `ADAPTERS`; nothing else changes. */
export interface SourceAdapter {
  id: string;
  list(fetcher: typeof fetch): Promise<SourceItem[]>;
}

const ADAPTERS: Record<string, SourceAdapter> = { nasa: nasaAdapter };
const { designs: D, designSources: S, designSyncRuns: Run } = schema;

async function download(url: string, fetcher: typeof fetch, maxBytes: number): Promise<Buffer> {
  const r = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > maxBytes) throw new Error(`${url} is too large`);
  return b;
}

/**
 * Brings one source up to date. Unchanged items are skipped by revision, the same file from two
 * places is counted as a duplicate, one bad item does not stop the rest, and every run is recorded.
 * New items wait for a person to publish them.
 */
export async function syncSource(sourceId: string, o: { fetcher?: typeof fetch; limit?: number; publish?: boolean } = {}): Promise<typeof Run.$inferSelect> {
  const [source] = await db.select().from(S).where(eq(S.id, sourceId));
  const adapter = ADAPTERS[sourceId];
  if (!source?.enabled || !adapter) throw new Error(`Source ${sourceId} is switched off or has no adapter`);
  const fetcher = o.fetcher ?? fetch;
  const [run] = await db.insert(Run).values({ sourceId }).returning();
  const n = { seen: 0, created: 0, updated: 0, duplicates: 0, skipped: 0 };
  const errors: string[] = [];
  try {
    for (const item of (await adapter.list(fetcher)).slice(0, o.limit)) {
      n.seen++;
      try {
        const [existing] = await db.select().from(D).where(and(eq(D.sourceId, sourceId), eq(D.sourceRef, item.ref)));
        if (existing?.sourceRevision === item.revision) {
          n.skipped++;
          continue;
        }
        const model = await storeDerived({ data: await download(item.modelUrl, fetcher, 40 * 1024 * 1024), filename: item.modelName, contentType: "model/stl", purpose: "model" });
        const twin = await findDuplicate(model.sha256!, existing?.id);
        if (twin) {
          n.duplicates++;
          continue;
        }
        let imageFileId = existing?.imageFileId ?? null;
        if (item.imageUrl) {
          const picture = await sharp(await download(item.imageUrl, fetcher, 25 * 1024 * 1024)).resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 84 }).toBuffer();
          imageFileId = (await storeDerived({ data: picture, filename: "picture.jpg", contentType: "image/jpeg", purpose: "photo" })).id;
        }
        await db.transaction(async (tx) => {
          await startAnalysis(tx, model, { background: true });
          const values = { title: item.title, summary: item.summary, sourceRevision: item.revision, creatorName: item.creatorName, creatorUrl: item.creatorUrl, sourceUrl: item.sourceUrl, categoryId: item.categoryId, licenceId: item.licenceId, modelFileId: model.id, contentSha: model.sha256, imageFileId, imageNote: item.imageNote, tint: item.tint, needsSupports: true, defaultMaterialId: "pla", search: searchText(item, "space nasa science") };
          // A new file is a new thing to print, so a person looks at it again before anyone can buy it.
          if (existing) await tx.update(D).set({ ...values, ...(existing.status === "published" && { status: "pending_review" as const, featuredRank: null }) }).where(eq(D.id, existing.id));
          else await tx.insert(D).values({ ...values, sourceId, sourceRef: item.ref, into: sourceId === "nasa" ? ["space"] : [], slug: await freeSlug(D, item.title, tx), status: o.publish ? "published" : "pending_review", publishedAt: o.publish ? new Date() : null });
        });
        if (existing) n.updated++;
        else n.created++;
      } catch (e) {
        errors.push(`${item.ref}: ${describeError(e)}`);
      }
    }
    const failed = n.seen > 0 && errors.length === n.seen;
    await db.update(S).set(failed ? {} : { lastSuccessAt: new Date() }).where(failed ? sql`false` : eq(S.id, sourceId));
    return (await db.update(Run).set({ ...n, status: failed ? "failed" : "succeeded", finishedAt: new Date(), error: errors.length ? errors.slice(0, 10).join("\n").slice(0, 2000) : null }).where(eq(Run.id, run.id)).returning())[0];
  } catch (e) {
    // The library keeps showing what it already has.
    await db.update(Run).set({ ...n, status: "failed", finishedAt: new Date(), error: describeError(e) }).where(eq(Run.id, run.id));
    throw e;
  }
}
