import { z } from "zod";
import { openToAll } from "@/server/files/listed";

/** 204 if anybody may open this file, 404 if not. `src/proxy.ts` asks here before a picture is resized, because it cannot reach the database itself. */
export async function GET(_req: Request, { params }: RouteContext<"/api/files/[id]/open">) {
  const { id } = await params;
  const open = z.uuid().safeParse(id).success && (await openToAll(id));
  return new Response(null, { status: open ? 204 : 404, headers: { "cache-control": "no-store" } });
}
