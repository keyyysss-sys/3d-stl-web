import { mkdir, readdir, rename, rm, stat, statfs, utimes, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { and, asc, eq, gt } from "drizzle-orm";
import { POLICY } from "../config";
import { count } from "../lib/format";
import { db, schema } from "./db";
import { storage } from "./storage";

const { files: F } = schema, HOUR = 3600_000, GB = 1024 ** 3;

/**
 * Keeps a second copy of every stored file in `dir`, because no plan at Supabase backs them up. Only what is new is fetched. A copy is
 * marked each time as still needed, and goes when it was not for nearly as long as copies of the database are kept. Until then a file that was
 * deleted by mistake can be put back. `lost` counts files we never copied and that the bucket does not have either.
 */
export async function copyFiles(dir: string, now = new Date(), room = 2 * GB): Promise<{ copied: number; lost: number; dropped: number }> {
  const root = resolve(dir);
  let copied = 0, lost = 0, dropped = 0, last = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const some = await db.select({ id: F.id, key: F.storageKey, bytes: F.bytes }).from(F).where(and(eq(F.status, "stored"), gt(F.id, last))).orderBy(asc(F.id)).limit(500);
    if (!some.length) break;
    last = some.at(-1)!.id;
    for (const f of some) {
      const to = resolve(join(root, f.key));
      if (!to.startsWith(root + sep)) throw new Error("Bad storage key");
      if ((await stat(to).catch(() => null))?.size !== f.bytes) {
        const data = await storage().get(f.key).catch(async (e) => {
          // Deleted in this very moment, or really gone?
          if ((await storage().size(f.key)) !== null) throw e;
          if (await db.$count(F, and(eq(F.id, f.id), eq(F.status, "stored")))) lost++;
          return null;
        });
        if (!data) continue;
        await mkdir(dirname(to), { recursive: true });
        const { bavail, bsize } = await statfs(root);
        if (bavail * bsize - data.length < room) throw new Error("The disk is nearly full, so not all files could be copied");
        await writeFile(`${to}.half`, data);
        await rename(`${to}.half`, to);
        copied++;
      }
      await utimes(to, now, now);
    }
  }
  // A day early, because it may be a while until the next look.
  const old = now.getTime() - (POLICY.keepBackupsDays - 1) * 24 * HOUR;
  for (const e of await readdir(root, { recursive: true, withFileTypes: true })) {
    const p = join(e.parentPath, e.name);
    if (!e.isFile() || (await stat(p)).mtimeMs >= old) continue;
    await rm(p);
    dropped++;
  }
  return { copied, lost, dropped };
}

/** What is wrong with the nightly copies of the database that `scripts/backup.sh` puts in `dir`, or null when there is a fresh one. */
export async function lateCopy(dir: string, now = new Date()): Promise<string | null> {
  const made = await Promise.all((await readdir(dir)).filter((n) => n.endsWith(".dump")).map(async (n) => (await stat(join(dir, n))).mtimeMs));
  if (!made.length) return "There is no copy of the database at all.";
  const hours = Math.floor((now.getTime() - Math.max(...made)) / HOUR);
  return hours < 30 ? null : `The last copy of the database is ${count(hours, "hour")} old. There should be a new one every night.`;
}
