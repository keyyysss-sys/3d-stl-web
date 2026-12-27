import { and, arrayContains, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db";
import type { State } from "../delivery/calendar";
import { Refused } from "../errors";
import { getFile, ownsFile } from "../files/service";
import { limit } from "../limits";
import { freeSlug, rename } from "./makers";
import { sendSchoolLink, STUDENT, STUDYING, studyColumns, type Study } from "./students";

const { designers: D, designerSpecialisations: DS, designerServices: SV, portfolioItems: PI } = schema;
export type Designer = typeof D.$inferSelect;
export type DesignerProfile = Pick<Designer, "displayName" | "company" | "headline" | "bio" | "yearsExperience" | "software" | "hourlyRateCents" | "minimumProjectCents" | "availability" | "suburb" | "state" | "postcode" | "links"> & Partial<Pick<Designer, "into" | "mat">> & { specialisationIds: string[]; /** Where they study, if they do. */ study?: Study | null };

const TOO_MANY_LINKS = "You have asked for a lot of links today. Please try again tomorrow.";

/** Only plain web links, so a profile cannot carry a script or a tracking scheme. */
export function cleanLinks(links: { label: string; url: string }[]) {
  return links.filter((l) => l.url.trim()).map((l) => {
    const u = URL.parse(l.url.trim());
    if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) throw new Refused(`${l.url} is not a web address. It should start with https://`);
    return { label: l.label.trim().slice(0, 40) || u.hostname.replace(/^www\./, ""), url: u.toString() };
  }).slice(0, 6);
}

export async function saveDesignerProfile(userId: string, i: DesignerProfile): Promise<Designer> {
  if (!i.specialisationIds.length) throw new Refused("Choose at least one thing you do.");
  const { specialisationIds, study = null, ...rest } = i;
  // Every new address gets an email, so this must not become a way to write to strangers.
  const [seen] = await db.select({ email: D.schoolEmail }).from(D).where(eq(D.userId, userId)), wanted = studyColumns(undefined, study).schoolEmail;
  if (wanted && wanted !== seen?.email) await limit(`school:${userId}`, 5, 86_400, TOO_MANY_LINKS);
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(D).where(eq(D.userId, userId)).for("update");
    await rename(tx, userId, existing, i.displayName);
    const values = { ...rest, ...studyColumns(existing, study), links: cleanLinks(i.links) };
    const [d] = existing ? await tx.update(D).set(values).where(eq(D.id, existing.id)).returning() : await tx.insert(D).values({ ...values, userId, slug: await freeSlug(D, i.displayName, tx) }).onConflictDoUpdate({ target: D.userId, set: values }).returning();
    await tx.delete(DS).where(eq(DS.designerId, d.id));
    await tx.insert(DS).values([...new Set(specialisationIds)].map((specialisationId) => ({ designerId: d.id, specialisationId }))).onConflictDoNothing();
    if (d.schoolEmail && d.schoolEmail !== existing?.schoolEmail) await sendSchoolLink(tx, d);
    return d;
  });
}

/** They lost the email, or it never came. */
export async function askSchoolAgain(userId: string): Promise<void> {
  const d = await own(userId);
  if (!d.schoolEmail) throw new Refused("Add your school email to your profile first.");
  await limit(`school:${userId}`, 5, 86_400, TOO_MANY_LINKS);
  await sendSchoolLink(db, d);
}

async function own(userId: string): Promise<Designer> {
  const [d] = await db.select().from(D).where(eq(D.userId, userId));
  if (!d) throw new Refused("Fill in your designer profile first.");
  return d;
}

/** More than anybody would read, and few enough that one person cannot fill the pages everybody shares. */
const MOST = { services: 20, work: 30 };

export async function saveService(userId: string, id: string | null, i: { title: string; description: string; pricing: "fixed" | "hourly"; priceCents: number; deliveryDays: number }): Promise<void> {
  const d = await own(userId);
  if (id) await db.update(SV).set(i).where(and(eq(SV.id, id), eq(SV.designerId, d.id)));
  else {
    if ((await db.$count(SV, and(eq(SV.designerId, d.id), eq(SV.active, true)))) >= MOST.services) throw new Refused(`You have ${MOST.services} services, which is the most we show. Remove one first.`);
    await db.insert(SV).values({ ...i, designerId: d.id });
  }
}
export async function removeService(userId: string, id: string): Promise<void> {
  await db.update(SV).set({ active: false }).where(and(eq(SV.id, id), eq(SV.designerId, (await own(userId)).id)));
}

export async function addPortfolioItem(userId: string, i: { title: string; description: string; imageFileId: string | null; externalUrl: string | null }): Promise<void> {
  const d = await own(userId);
  if (!i.imageFileId && !i.externalUrl) throw new Refused("Add a picture or a link.");
  if (i.imageFileId) {
    const f = await getFile(i.imageFileId);
    if (!f || f.purpose !== "portfolio" || f.status !== "stored" || !ownsFile(f, { userId, visitorId: null })) throw new Refused("That picture did not finish uploading. Please add it again.");
  }
  if ((await db.$count(PI, eq(PI.designerId, d.id))) >= MOST.work) throw new Refused(`You have ${MOST.work} pieces of work, which is the most we show. Remove one first.`);
  const externalUrl = i.externalUrl ? cleanLinks([{ label: "", url: i.externalUrl }])[0].url : null;
  await db.insert(PI).values({ ...i, externalUrl, designerId: d.id, position: sql`(select coalesce(max(position), 0) + 1 from portfolio_items where designer_id = ${d.id})` });
}
export async function removePortfolioItem(userId: string, id: string): Promise<void> {
  await db.delete(PI).where(and(eq(PI.id, id), eq(PI.designerId, (await own(userId)).id)));
}

export async function submitDesigner(userId: string): Promise<void> {
  const d = await own(userId);
  if (d.status !== "draft") return;
  const { services, portfolio } = await detailsOf([d.id]);
  if (!services.length) throw new Refused("Add at least one service first, so customers know what to ask you for.");
  if (!portfolio.length) throw new Refused("Add at least one piece of work first. It is the first thing customers look at.");
  await db.update(D).set({ status: "pending_review" }).where(eq(D.id, d.id));
}
export async function setDesignerPaused(userId: string, paused: boolean): Promise<void> {
  await db.update(D).set({ pausedAt: paused ? new Date() : null }).where(eq(D.id, (await own(userId)).id));
}

export async function detailsOf(designerIds: string[]) {
  if (!designerIds.length) return { specs: [], services: [], portfolio: [] };
  const [specs, services, portfolio] = await Promise.all([
    db.select({ designerId: DS.designerId, id: schema.specialisations.id, name: schema.specialisations.name }).from(DS).innerJoin(schema.specialisations, eq(schema.specialisations.id, DS.specialisationId)).where(inArray(DS.designerId, designerIds)).orderBy(schema.specialisations.position),
    db.select().from(SV).where(and(inArray(SV.designerId, designerIds), eq(SV.active, true))).orderBy(SV.priceCents),
    db.select().from(PI).where(inArray(PI.designerId, designerIds)).orderBy(PI.position),
  ]);
  return { specs, services, portfolio };
}

/** What a visitor may see. The school address is not in it, so no page can show it by mistake. */
const { course: _c, school: _s, schoolEmail: _e, schoolConfirmedAt: _a, ...OPEN } = getTableColumns(D);

/** A live designer who is not resting. */
export const designerTakesWork = (includeDemo: boolean) => and(eq(D.status, "active"), isNull(D.pausedAt), includeDemo ? undefined : eq(D.isDemo, false));

/**
 * Designers taking work: students first, then by how soon they can start, then by earned reviews. The page says that
 * students come first, because an order that is not explained looks like a verdict on the work.
 */
export async function listDesigners(f: { slug?: string; specialisationId?: string | null; state?: State | null; into?: string | null; includeDemo: boolean; limit?: number; excludeUserId?: string | null }) {
  const rows = await db.select({ ...OPEN, student: STUDENT }).from(D).where(and(
    designerTakesWork(f.includeDemo), f.slug === undefined ? undefined : eq(D.slug, f.slug), f.state ? eq(D.state, f.state) : undefined, f.into ? arrayContains(D.into, [f.into]) : undefined, f.excludeUserId ? sql`${D.userId} <> ${f.excludeUserId}` : undefined,
    f.specialisationId ? sql`exists (select 1 from designer_specialisations ds where ds.designer_id = ${D.id} and ds.specialisation_id = ${f.specialisationId})` : undefined,
  )).orderBy(sql`${STUDYING} desc`, sql`${D.availability}`, sql`case when ${D.ratingCount} > 0 then ${D.ratingSum}::float8 / ${D.ratingCount} else 0 end desc`, D.createdAt).limit(f.limit ?? 40);
  const { specs, services, portfolio } = await detailsOf(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, specs: specs.filter((s) => s.designerId === r.id), services: services.filter((s) => s.designerId === r.id), portfolio: portfolio.filter((p) => p.designerId === r.id) }));
}
export type ListedDesigner = Awaited<ReturnType<typeof listDesigners>>[number];
