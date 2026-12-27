import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { closeDb, db } from "@/server/db";
import { closeTheWebAddress } from "@/server/db/closed";
import { env, resetEnvForTests } from "@/server/env";

/** Stands in for the pooler that managed databases put in front. It knows a few settings, and refuses whoever arrives with another. */
let pooler: Server;
const refused: string[] = [], direct = process.env.DATABASE_URL!;
const use = async (url: string) => { await closeDb(); process.env.DATABASE_URL = url; resetEnvForTests(); };

beforeAll(async () => {
  const to = new URL(env().DATABASE_URL);
  pooler = createServer((client) => {
    client.on("error", () => {});
    client.once("data", (hello) => {
      const words = hello.subarray(8).toString().split("\0"), odd = words.find((w, i) => i % 2 === 0 && w && !["user", "database", "client_encoding", "application_name"].includes(w));
      if (odd) {
        refused.push(odd);
        const why = Buffer.from(`SFATAL\0C08P01\0Munsupported startup parameter: ${odd}\0\0`), size = Buffer.alloc(4);
        size.writeInt32BE(why.length + 4);
        return client.end(Buffer.concat([Buffer.from("E"), size, why]));
      }
      const server = connect(Number(to.port || 5432), to.hostname, () => { server.write(hello); client.pipe(server).pipe(client); });
      server.on("error", () => client.destroy());
      client.on("close", () => server.destroy());
    });
  });
  await new Promise<void>((done) => pooler.listen(0, "127.0.0.1", done));
  await use(Object.assign(new URL(direct), { hostname: "127.0.0.1", port: String((pooler.address() as AddressInfo).port) }).toString());
});
afterAll(async () => {
  await use(direct);
  await closeDb();
  pooler.close();
});

it("works behind a pooler, and still gives up on a query that is stuck", async () => {
  const { rows } = await db.execute(sql`select current_setting('statement_timeout') as query, current_setting('idle_in_transaction_session_timeout') as idle`);
  expect(rows).toEqual([{ query: "30s", idle: "1min" }]);
  expect(await db.transaction(async (tx) => (await tx.execute(sql`select 1 as one`)).rows)).toEqual([{ one: 1 }]);
  expect(refused).toEqual([]);
});

it("shuts the web address that Supabase puts in front of every table, also for tables that come later", async (test) => {
  const { rows: [me] } = await db.execute<{ able: boolean }>(sql`select rolsuper or rolcreaterole as able from pg_roles where rolname = current_user`);
  test.skip(!me.able, "this login may not make roles");
  // Everything happens in one transaction that is taken back, because these roles belong to the whole database server.
  const back = new Error("take it back");
  await expect(db.transaction(async (tx) => {
    await tx.execute(sql`do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if; end loop; end $$`);
    // This is how Supabase sets a new project up.
    for (const kind of ["tables", "sequences", "functions"]) for (const how of [`alter default privileges in schema public grant all on ${kind} to`, `grant all on all ${kind} in schema public to`]) await tx.execute(sql.raw(`${how} anon, authenticated, service_role`));
    const may = async (what: ReturnType<typeof sql>) => (await tx.execute<{ yes: boolean }>(sql`select bool_or(${what}) as yes from unnest(array['anon', 'authenticated', 'service_role']) r`)).rows[0].yes;
    expect(await may(sql`has_table_privilege(r, 'users', 'select')`)).toBe(true);

    expect(await closeTheWebAddress(tx)).toBe(true);
    await tx.execute(sql`create table made_later (id serial primary key)`);
    await tx.execute(sql`create function called_later() returns int language sql as 'select 1'`);
    expect(await may(sql`exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r, c.oid, 'select, insert, update, delete, truncate'))`)).toBe(false);
    expect(await may(sql`exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'execute'))`)).toBe(false);
    // The site owns the tables, so the second lock does not get in its way.
    expect((await tx.execute(sql`select relrowsecurity as on from pg_class where oid = 'users'::regclass`)).rows).toEqual([{ on: true }]);
    expect((await tx.execute(sql`insert into users (id, name, email) values (gen_random_uuid(), 'Sam', 'sam@example.test') returning name`)).rows).toEqual([{ name: "Sam" }]);
    throw back;
  })).rejects.toBe(back);
});
