/**
 * Loads the facts the app cannot run without: printers, materials, categories, licences,
 * design sources and suburbs. Safe to run on every deploy.
 */
import { readFileSync } from "node:fs";
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { CATEGORIES, LICENCES, MATERIALS, SOURCES, SPECIALISATIONS } from "../db/reference/catalogue";
import { PRINTERS } from "../db/reference/printers";
import { closeDb, db, schema } from "../src/server/db";

/** Update every column except the listed ones when the row already exists. */
function overwrite(table: PgTable, keep: string[]): Record<string, SQL> {
  return Object.fromEntries(Object.entries(getTableColumns(table)).filter(([k]) => !keep.includes(k)).map(([k, c]) => [k, sql.raw(`excluded."${c.name}"`)]));
}

await db.transaction(async (tx) => {
  await tx.insert(schema.materials).values(MATERIALS).onConflictDoUpdate({ target: schema.materials.id, set: overwrite(schema.materials, ["id"]) });
  await tx.insert(schema.categories).values(CATEGORIES).onConflictDoUpdate({ target: schema.categories.id, set: overwrite(schema.categories, ["id"]) });
  await tx.insert(schema.specialisations).values(SPECIALISATIONS).onConflictDoUpdate({ target: schema.specialisations.id, set: overwrite(schema.specialisations, ["id"]) });
  await tx.insert(schema.licences).values(LICENCES).onConflictDoUpdate({ target: schema.licences.id, set: overwrite(schema.licences, ["id"]) });
  // Staff can switch a source off, so a redeploy must not switch it back on.
  await tx.insert(schema.designSources).values(SOURCES).onConflictDoUpdate({ target: schema.designSources.id, set: overwrite(schema.designSources, ["id", "enabled", "lastSuccessAt", "cursor"]) });

  for (const p of PRINTERS) {
    await tx.insert(schema.printerModels).values(p.model).onConflictDoUpdate({ target: schema.printerModels.id, set: overwrite(schema.printerModels, ["id"]) });
    await tx.delete(schema.printerModelFacts).where(sql`${schema.printerModelFacts.modelId} = ${p.model.id}`);
    await tx.insert(schema.printerModelFacts).values(p.facts.map((x) => ({ ...x, modelId: p.model.id })));
    await tx.delete(schema.modelMaterials).where(sql`${schema.modelMaterials.modelId} = ${p.model.id}`);
    await tx.insert(schema.modelMaterials).values(p.materials.map((x) => ({ ...x, modelId: p.model.id })));
  }

  const places = readFileSync("db/reference/localities.tsv", "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l, i) => {
    const [name, state, postcode, lat, lng] = l.split("\t");
    return { id: i + 1, name, state, postcode, lat: Number(lat), lng: Number(lng) };
  });
  await tx.execute(sql`truncate localities`);
  await tx.execute(sql`insert into localities (id, name, state, postcode, lat, lng)
    select id, name, state::au_state, postcode, lat, lng from jsonb_to_recordset(${JSON.stringify(places)}::jsonb)
    as x(id int, name text, state text, postcode text, lat float8, lng float8)`);
  console.log(`Reference data: ${PRINTERS.length} printer models, ${MATERIALS.length} materials, ${places.length} suburbs and towns.`);
});
await closeDb();
