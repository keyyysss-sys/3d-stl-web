import { sql } from "drizzle-orm";
import { db, type Conn } from "./index";

/**
 * Supabase puts a web address in front of every database. Whoever has the project's public key can read and write each table in
 * `public` through it, unless somebody takes that right away. The site never uses that address, so nobody gets anything there:
 * not from the tables we have, and not from the ones a later update adds. The site itself owns the tables and notices nothing.
 *
 * Runs after every update of the database. Does nothing where those three roles do not exist. Says whether it did something.
 */
export async function closeTheWebAddress(conn: Conn = db): Promise<boolean> {
  const { rows: roles } = await conn.execute<{ r: string }>(sql`select rolname as r from pg_roles where rolname in ('anon', 'authenticated', 'service_role') order by 1`);
  if (!roles.length) return false;
  const them = sql.raw(roles.map(({ r }) => `"${r}"`).join(", "));
  await conn.transaction(async (tx) => {
    for (const kind of [sql`tables`, sql`sequences`, sql`functions`]) {
      await tx.execute(sql`alter default privileges in schema public revoke all on ${kind} from ${them}`);
      await tx.execute(sql`revoke all on all ${kind} in schema public from ${them}`);
    }
    // A new function may be called by everybody unless that is taken back.
    await tx.execute(sql`alter default privileges revoke execute on functions from public`);
    await tx.execute(sql`revoke execute on all functions in schema public from public`);
    // A second lock, for the day somebody gives a right back by hand. Whoever owns a table walks past it.
    const { rows } = await tx.execute<{ t: string }>(sql`select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity and pg_has_role(relowner, 'usage')`);
    for (const { t } of rows) await tx.execute(sql`alter table public.${sql.identifier(t)} enable row level security`);
  });
  return true;
}
