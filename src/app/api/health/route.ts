import { sql } from "drizzle-orm";
import { io } from "next/cache";
import { db } from "@/server/db";

/** For load balancers. Says whether this server can do its job, and nothing about how it is set up. */
export async function GET() {
  await io();
  const ask = async () => db.execute(sql`select 1`); // Without its settings, asking fails before there is anything to wait for.
  const ok = await ask().then(() => true, () => false);
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
