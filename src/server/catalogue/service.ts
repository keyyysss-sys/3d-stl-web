import { and, arrayContains, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { intoText } from "../../lib/hobbies";
import { db, schema } from "../db";
import { Refused } from "../errors";
import { getFile, ownsFile, startAnalysis, type Viewer } from "../files/service";
import { formatFromName } from "../mesh/types";
import { freeSlug } from "../people/makers";

const { designs: D, licences: L, categories: C, designSources: S } = schema;

export const LISTING = {
  id: D.id, slug: D.slug, title: D.title, summary: D.summary, description: D.description, creatorName: D.creatorName, creatorUrl: D.creatorUrl, imagePath: D.imagePath, imageFileId: D.imageFileId, imageNote: D.imageNote, tint: D.tint,
  sourceUrl: D.sourceUrl, modelFileId: D.modelFileId, defaultMaterialId: D.defaultMaterialId, publishedAt: D.publishedAt, into: D.into, categoryId: C.id, categoryName: C.name,
  licenceId: L.id, licenceName: L.name, licenceUrl: L.url, licenceSummary: L.summary, allowsPaidPrinting: L.allowsPaidPrinting, requiresAttribution: L.requiresAttribution, sourceId: S.id, sourceName: S.name,
} as const;

const base = () => db.select(LISTING).from(D).innerJoin(C, eq(C.id, D.categoryId)).innerJoin(L, eq(L.id, D.licenceId)).innerJoin(S, eq(S.id, D.sourceId)).$dynamic();
export type Listing = Awaited<ReturnType<typeof base>>[number];

/** Turns plain words into a search where any word can match and the end of a word is optional. */
export function tsQuery(words: string): SQL | null {
  const terms = words.toLowerCase().match(/[a-z0-9]+/g)?.slice(0, 12) ?? [];
  return terms.length ? sql`to_tsquery('english', ${terms.map((t) => `${t}:*`).join(" | ")})` : null;
}

export async function listDesigns(f: { q?: string | null; categoryId?: string | null; /** A hobby it is for. */ into?: string | null; featured?: boolean; sourceId?: string | null; limit?: number; offset?: number }): Promise<{ items: Listing[]; total: number }> {
  const query = f.q ? tsQuery(f.q) : null;
  const vector = sql`to_tsvector('english', ${D.search})`;
  const where = and(eq(D.status, "published"), f.categoryId ? eq(D.categoryId, f.categoryId) : undefined, f.into ? arrayContains(D.into, [f.into]) : undefined, f.sourceId ? eq(D.sourceId, f.sourceId) : undefined, f.featured ? sql`${D.featuredRank} is not null` : undefined, query ? sql`${vector} @@ ${query}` : undefined);
  const [items, [n]] = await Promise.all([
    base().where(where).orderBy(query ? sql`ts_rank(${vector}, ${query}) desc` : sql`${D.featuredRank} asc nulls last`, desc(D.publishedAt), D.id).limit(f.limit ?? 24).offset(f.offset ?? 0),
    db.select({ n: sql<number>`count(*)` }).from(D).where(where),
  ]);
  return { items, total: Number(n.n) };
}

export async function getListing(slug: string): Promise<Listing | undefined> {
  return (await base().where(and(eq(D.slug, slug), eq(D.status, "published"))))[0];
}

export async function listingsById(ids: string[]): Promise<Listing[]> {
  return ids.length ? base().where(and(inArray(D.id, ids), eq(D.status, "published"))) : [];
}

export async function categoryCounts() {
  return db.select({ id: C.id, name: C.name, blurb: C.blurb, n: sql<number>`count(${D.id})::int` }).from(C).leftJoin(D, and(eq(D.categoryId, C.id), eq(D.status, "published"))).groupBy(C.id).orderBy(C.position);
}

/** Duplicate test for creators and for syncs: the same bytes are the same design. */
export async function findDuplicate(sha: string, exceptId?: string) {
  return (await db.select({ id: D.id, slug: D.slug, title: D.title, sourceId: D.sourceId, status: D.status }).from(D).where(and(eq(D.contentSha, sha), sql`${D.status} <> 'hidden'`, exceptId ? sql`${D.id} <> ${exceptId}` : undefined)))[0];
}

export type Submission = { title: string; summary: string; description: string; categoryId: string; licenceId: string; modelFileId: string; imageFileId: string; sourceUrl: string | null; creatorName: string; into?: string[]; confirmsRights: boolean };

/** A creator lists their own design. Nothing is public until a person has checked it. */
export async function submitDesign(user: { id: string }, viewer: Viewer, i: Submission): Promise<string> {
  if (!i.confirmsRights) throw new Refused("Please confirm that you made this, or have permission to list it.");
  const [licence] = await db.select().from(L).where(eq(L.id, i.licenceId));
  if (!licence || ["original", "nasa"].includes(licence.id)) throw new Refused("Choose a licence from the list.");
  const [model, image] = [await getFile(i.modelFileId), await getFile(i.imageFileId)];
  if (!model || model.status !== "stored" || !ownsFile(model, viewer) || !formatFromName(model.filename)) throw new Refused("Add the 3D file people will print.");
  if (!image || image.status !== "stored" || !ownsFile(image, viewer) || !image.contentType.startsWith("image/")) throw new Refused("Add a photo or render of the design.");
  const twin = await findDuplicate(model.sha256!);
  // What is still waiting for its check is nobody else's business yet, its title included.
  if (twin) throw new Refused(twin.status === "published" ? `This exact file is already listed as ${twin.title}.` : "Somebody has already sent us this exact file. If you made it, write to us.", 409);
  if (i.sourceUrl && !/^https?:$/.test(URL.parse(i.sourceUrl)?.protocol ?? "")) throw new Refused("That link is not a web address. It should start with https://");
  return db.transaction(async (tx) => {
    const slug = await freeSlug(D, i.title, tx);
    await startAnalysis(tx, model);
    const { confirmsRights: _c, ...rest } = i;
    const [d] = await tx.insert(D).values({ ...rest, slug, sourceId: "creators", sourceRef: model.id, creatorId: user.id, contentSha: model.sha256, status: "pending_review", needsSupports: true, imageNote: "Picture supplied by the creator", search: searchText(i, intoText(i.into ?? [])) }).returning();
    return d.id;
  });
}

/** The creator takes their own design down. */
export async function withdrawDesign(userId: string, id: string): Promise<void> {
  const [d] = await db.update(D).set({ status: "hidden", featuredRank: null }).where(and(eq(D.id, id), eq(D.creatorId, userId), inArray(D.status, ["published", "pending_review"]))).returning({ id: D.id });
  if (!d) throw new Refused("That design is not listed any more.", 409);
}

export const searchText = (i: { title: string; summary: string; description?: string; creatorName: string }, extra = "") => [i.title, i.title, i.summary, i.description ?? "", i.creatorName, extra].join(" ");
