import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../env";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
/** A transaction or the pool. Services accept either, so callers decide the boundary. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Conn = Db | Tx;

const store = globalThis as unknown as { __pool?: pg.Pool; __db?: Db };

function pool(): pg.Pool {
  store.__pool ??= new pg.Pool({
    connectionString: env().DATABASE_URL,
    max: 10,
    // A stuck query should fail the request, not hang the pool.
    statement_timeout: 30_000,
    idle_in_transaction_session_timeout: 60_000,
  });
  return store.__pool;
}

/** Lazy, so importing a module never opens a connection during the build. */
export const db: Db = new Proxy({} as Db, {
  get(_t, prop) {
    store.__db ??= drizzle(pool(), { schema });
    const value = Reflect.get(store.__db, prop);
    return typeof value === "function" ? value.bind(store.__db) : value;
  },
});

export async function closeDb() {
  await store.__pool?.end();
  store.__pool = undefined;
  store.__db = undefined;
}

export { schema };
