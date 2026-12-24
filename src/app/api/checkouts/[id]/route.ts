import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { Refused } from "@/server/errors";
import { endpoint } from "@/server/http";

/** Has the payment been confirmed yet? Only a signed message from the payment provider can change the answer. */
export const GET = (req: Request, { params }: RouteContext<"/api/checkouts/[id]">) => endpoint(req, async () => {
  const id = z.uuid().parse((await params).id);
  const v = await getViewer();
  const C = schema.checkouts;
  const [c] = await db.select({ status: C.status }).from(C).where(and(eq(C.id, id), or(v.userId ? eq(C.userId, v.userId) : undefined, v.visitorId ? eq(C.visitorId, v.visitorId) : undefined)));
  if (!c || (!v.userId && !v.visitorId)) throw new Refused("We could not find that payment.", 404);
  return c;
});
