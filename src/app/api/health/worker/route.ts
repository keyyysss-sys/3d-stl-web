import { io } from "next/cache";
import { workerKeepsUp } from "@/server/jobs/queue";

/** For an uptime checker, and not for a load balancer: when the worker stops, the site itself is fine and should stay. */
export async function GET() {
  await io();
  const ask = async () => workerKeepsUp();
  const ok = await ask().catch(() => false);
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
