import { and, eq, inArray } from "drizzle-orm";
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

/** Which of these they have kept. */
export async function savedAmong(v: Viewer, kind: Savable["kind"], ids: string[]): Promise<Set<string>> {
  if (!ids.length || (!v.userId && !v.visitorId)) return new Set();
  const rows = await db.select({ id: column[kind] }).from(S).where(and(theirSaved(v), inArray(column[kind], ids)));
  return new Set(rows.map((r) => r.id!));
}
export const isSaved = async (v: Viewer, i: Savable): Promise<boolean> => (await savedAmong(v, i.kind, [i.id])).has(i.id);
