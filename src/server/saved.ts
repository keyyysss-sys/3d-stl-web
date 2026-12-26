import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { Refused } from "./errors";
import type { Viewer } from "./files/service";
import { theirSaved } from "./whose";

const S = schema.savedItems;
export type Savable = { kind: "design" | "designer" | "printer"; id: string };
const column = { design: S.designId, designer: S.designerId, printer: S.printerId } as const;
const key = { design: "designId", designer: "designerId", printer: "printerId" } as const;

/** Keeps something for later, in the account or, without one, for this browser. Returns true if it is saved afterwards. */
export async function toggleSaved(v: Viewer, i: Savable): Promise<boolean> {
  if (!v.userId && !v.visitorId) throw new Refused("Please allow cookies so we can keep this for you.");
  const gone = await db.delete(S).where(and(theirSaved(v), eq(column[i.kind], i.id))).returning({ id: S.id });
  if (gone.length) return false;
  await db.insert(S).values({ ...(v.userId ? { userId: v.userId } : { visitorId: v.visitorId }), [key[i.kind]]: i.id }).onConflictDoNothing();
  return true;
}

export async function isSaved(v: Viewer, i: Savable): Promise<boolean> {
  if (!v.userId && !v.visitorId) return false;
  return (await db.select({ id: S.id }).from(S).where(and(theirSaved(v), eq(column[i.kind], i.id))).limit(1)).length > 0;
}
