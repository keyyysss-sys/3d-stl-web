import { sql } from "drizzle-orm";
import { uuidv7 } from "../lib/ids";
import { db, type Conn } from "./db";
import { Refused } from "./errors";

/**
 * Counts attempts in Postgres so the limit holds across every server.
 *
 * One address can be a whole university or phone network. A limit by address is there to stop a program, so it is always far above what one
 * person does, and what one person may do is counted by account, email or browser next to it.
 */
export async function limit(key: string, max: number, seconds: number, message = "That is a lot of tries in a short time. Please wait a few minutes and try again."): Promise<void> {
  if ((await spend(key, 1, seconds)) > max) throw new Refused(message, 429);
}

/** Adds to what has been used in this stretch of time, such as tries, megabytes or seconds of work, and says how much that is now. */
export async function spend(key: string, amount: number, seconds: number, conn: Conn = db): Promise<number> {
  const now = Date.now(), over = sql`rate_limits.last_request < ${now - seconds * 1000}`;
  const { rows } = await conn.execute<{ count: number }>(sql`
    insert into rate_limits (id, key, count, last_request) values (${uuidv7()}, ${`app:${key}`}, ${amount}, ${now})
    on conflict (key) do update set
      count = case when ${over} then ${amount} else rate_limits.count + ${amount} end,
      last_request = case when ${over} then ${now} else rate_limits.last_request end
    returning count`);
  return Number(rows[0].count);
}
