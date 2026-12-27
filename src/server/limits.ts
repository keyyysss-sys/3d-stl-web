import { sql } from "drizzle-orm";
import { uuidv7 } from "../lib/ids";
import { db } from "./db";
import { Refused } from "./errors";

/**
 * Counts attempts in Postgres so the limit holds across every server.
 *
 * One address can be a whole university or phone network. A limit by address is there to stop a program, so it is always far above what one
 * person does, and what one person may do is counted by account, email or browser next to it.
 */
export async function limit(key: string, max: number, seconds: number, message = "That is a lot of tries in a short time. Please wait a few minutes and try again."): Promise<void> {
  const now = Date.now();
  const { rows } = await db.execute<{ count: number }>(sql`
    insert into rate_limits (id, key, count, last_request) values (${uuidv7()}, ${`app:${key}`}, 1, ${now})
    on conflict (key) do update set
      count = case when rate_limits.last_request < ${now - seconds * 1000} then 1 else rate_limits.count + 1 end,
      last_request = case when rate_limits.last_request < ${now - seconds * 1000} then ${now} else rate_limits.last_request end
    returning count`);
  if (Number(rows[0].count) > max) throw new Refused(message, 429);
}
