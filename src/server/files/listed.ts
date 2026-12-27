import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db, schema } from "../db";

/**
 * What being listed means for everything that hangs off a listing. Nothing here is copied or remembered: it follows the listing
 * itself, so whatever is taken down takes its files, its pictures and its prices with it, and nobody has to remember to close them.
 */

/** Files anybody may open: the picture and the 3D file of a listed design, and the pictures of designers we list. */
export async function openToAll(id: string): Promise<boolean> {
  const { rows } = await db.execute(sql`
    select 1 from designs where status = 'published' and image_file_id = ${id}
    union all
    -- The mesh we made from an upload counts as the upload. Some creators let us print their design but not share the file.
    select 1 from designs where status = 'published' and licence_id <> 'authorised' and (model_file_id = ${id} or model_file_id in (select file_id from model_analyses where mesh_file_id = ${id}))
    union all
    select 1 from portfolio_items w join designers d on d.id = w.designer_id where d.status = 'active' and w.image_file_id = ${id}
    limit 1`);
  return rows.length > 0;
}

/** For pages about something older than today, such as an order: a design's picture or address, or null once the design is gone. */
export const whileListed = (column: PgColumn) => sql<string | null>`case when ${schema.designs.status} = 'published' then ${column} end`;

/** Which of these designs we still list. */
export async function listedOf(designIds: string[]): Promise<Set<string>> {
  const D = schema.designs;
  return new Set(designIds.length ? (await db.select({ id: D.id }).from(D).where(and(inArray(D.id, designIds), eq(D.status, "published")))).map((d) => d.id) : []);
}

/** True for a print of somebody's own file, and for a library design we still list. Takes the design's id. */
export const onOffer = (designId: PgColumn | SQL) => sql<boolean>`(${designId} is null or exists (select 1 from designs listed where listed.id = ${designId} and listed.status = 'published'))`;
