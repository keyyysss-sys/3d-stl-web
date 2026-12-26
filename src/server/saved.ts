import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";

const S = schema.savedItems;
export type Savable = { kind: "design" | "designer" | "printer"; id: string };
const column = { design: S.designId, designer: S.designerId, printer: S.printerId } as const;
const key = { design: "designId", designer: "designerId", printer: "printerId" } as const;

/** Returns true if the item is saved afterwards. */
export async function toggleSaved(userId: string, i: Savable): Promise<boolean> {
  const gone = await db.delete(S).where(and(eq(S.userId, userId), eq(column[i.kind], i.id))).returning({ id: S.id });
  if (gone.length) return false;
  await db.insert(S).values({ userId, [key[i.kind]]: i.id }).onConflictDoNothing();
  return true;
}

export async function isSaved(userId: string | null, i: Savable): Promise<boolean> {
  if (!userId) return false;
  return (await db.select({ id: S.id }).from(S).where(and(eq(S.userId, userId), eq(column[i.kind], i.id))).limit(1)).length > 0;
}

export async function savedBy(userId: string) {
  return db.select({ id: S.id, designId: S.designId, designerId: S.designerId, printerId: S.printerId }).from(S).where(eq(S.userId, userId)).orderBy(S.createdAt);
}
