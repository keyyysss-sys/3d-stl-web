import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgTransactionConfig } from "drizzle-orm/pg-core";
import pg from "pg";
import { env } from "../env";
import { connectTo } from "./address";
import * as schema from "./schema";

export type Db = NodePgDatabase;
/** A transaction or the pool. Services accept either, so callers decide the boundary. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Conn = Db | Tx;

const store = globalThis as unknown as { __pool?: pg.Pool; __db?: Db };

function pool(): pg.Pool {
  if (store.__pool) return store.__pool;
  store.__pool = new pg.Pool({
    ...connectTo(env().DATABASE_URL),
    max: 10,
    // A database that does not answer, or a stuck query, should fail the request, not hang it.
    connectionTimeoutMillis: 10_000,
    // Set once connected instead of while connecting: the poolers in front of managed databases refuse to connect with them.
    onConnect: (client) => client.query("set statement_timeout = '30s'; set idle_in_transaction_session_timeout = '60s'"),
  });
  // When the database restarts it drops connections nobody is using. The pool replaces them, but only if someone listens:
  // without this line the whole process would stop.
  store.__pool.on("error", (e) => console.error(JSON.stringify({ level: "warn", msg: "lost an idle database connection", error: e.message })));
  return store.__pool;
}

const ignore = () => {};
/**
 * Every transaction goes through here instead of straight to Drizzle, for the day the database restarts. The pool listens
 * only to connections nobody is using, so losing one in the middle of a transaction would stop the whole process. And
 * Drizzle never gives back a connection that turns out to be dead before its first statement, so we would run out of them.
 */
async function transaction<T>(run: (tx: Tx) => Promise<T>, config?: PgTransactionConfig): Promise<T> {
  const client = await pool().connect();
  // The statement that was running fails by itself. That is all anybody needs to hear.
  client.on("error", ignore);
  try {
    return await drizzle(client).transaction(run, config);
  } finally {
    client.off("error", ignore);
    client.release();
  }
}

/** Lazy, so importing a module never opens a connection during the build. */
export const db: Db = new Proxy({} as Db, {
  get(_t, prop) {
    if (prop === "transaction") return transaction;
    store.__db ??= drizzle(pool());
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
