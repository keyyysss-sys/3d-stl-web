import { and, eq, sql } from "drizzle-orm";
import { schema, type Conn } from "../db";
import { Refused } from "../errors";
import { getFile, startAnalysis, storeDerived, type FileRow } from "../files/service";
import { storage } from "../storage";

/** STL and OBJ files hold bare numbers. We read them as millimetres unless we are told otherwise. */
export const UNITS = { mm: 1, cm: 10, in: 25.4, m: 1000 } as const;
export type Unit = keyof typeof UNITS;
export const hasNoUnits = (format: string) => format === "stl" || format === "obj";
const LARGEST_MM = 3000;

/** Scales a normalised binary STL. Normals stay the same when every side grows by the same amount. */
export function scaleStl(stl: Uint8Array, factor: number): Buffer {
  const out = Buffer.from(stl), n = out.readUInt32LE(80);
  for (let t = 0, o = 84; t < n; t++, o += 50) for (let i = 12; i < 48; i += 4) out.writeFloatLE(out.readFloatLE(o + i) * factor, o + i);
  return out;
}

/** The file as it was sent in, whichever copy we are holding. */
export async function originalOf(conn: Conn, file: FileRow): Promise<FileRow> {
  return file.resizedFrom ? ((await getFile(file.resizedFrom, conn)) ?? file) : file;
}

/** A copy of a model at another size, with its own measurements. The file that was sent in is never changed. */
export async function resizedCopy(conn: Conn, original: FileRow, factor: number, label: string): Promise<FileRow> {
  if (Math.abs(factor - 1) < 1e-6) return original;
  const { files: F, modelAnalyses: A } = schema;
  const [a] = await conn.select().from(A).where(eq(A.fileId, original.id));
  if (a?.status !== "ready" || !a.meshFileId) throw new Refused("We are still reading this file. Try again in a moment.", 409);
  const longest = Math.max(a.sizeX!, a.sizeY!, a.sizeZ!) * factor;
  if (longest > LARGEST_MM) throw new Refused(`That would make it ${Math.round(longest / 1000)} metres long, which nobody can print.`);
  return conn.transaction(async (tx) => {
    // Two presses at once wait for each other here, and the second finds the copy the first one made.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`size:${original.id}:${factor}`}))`);
    const [known] = await tx.select().from(F).where(and(eq(F.resizedFrom, original.id), eq(F.scale, factor)));
    if (known) return known;
    const mesh = await getFile(a.meshFileId!, tx);
    const copy = await storeDerived({ data: scaleStl(await storage().get(mesh!.storageKey), factor), filename: `${original.filename.replace(/\.\w+$/, "")} (${label}).stl`, contentType: "model/stl", purpose: "model", ownerId: original.ownerId, visitorId: original.visitorId, resizedFrom: original.id, scale: factor }, tx);
    await startAnalysis(tx, copy);
    return copy;
  });
}
