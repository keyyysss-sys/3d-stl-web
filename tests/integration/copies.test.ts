import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POLICY } from "@/config";
import { copyFiles, lateCopy } from "@/server/copies";
import { db, schema } from "@/server/db";
import { storage } from "@/server/storage";
import { binaryStl, boxTris } from "../shapes";
import { openShop } from "./shop";
import { upload, visitor } from "./world";

openShop();
let dir = "";
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "fettle-copies-")); });
afterEach(async () => { vi.restoreAllMocks(); await rm(dir, { recursive: true }); });

const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const one = async (mm: number) => (await db.select().from(schema.files).where(eq(schema.files.id, (await upload(visitor(), binaryStl(boxTris(mm, 10, 5)), "clip.stl")).id)))[0];
const kept = async () => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).length;

it("copies each file once, and the copy is the same", async () => {
  const [a, b] = [await one(20), await one(30)];
  expect(await copyFiles(dir)).toEqual({ copied: 2, lost: 0, dropped: 0 });
  for (const f of [a, b]) expect((await readFile(join(dir, f.storageKey))).equals(await storage().get(f.storageKey))).toBe(true);
  await one(40);
  const read = vi.spyOn(storage(), "get");
  expect(await copyFiles(dir)).toEqual({ copied: 1, lost: 0, dropped: 0 });
  expect(read).toHaveBeenCalledOnce();
  // Half a file, from a night when the power went, is fetched again.
  await writeFile(join(dir, a.storageKey), "half");
  expect(await copyFiles(dir)).toMatchObject({ copied: 1 });
});

it("still has a file for nearly two weeks after it was deleted, and never longer than we promise", async () => {
  const [a, b] = [await one(20), await one(30)];
  await copyFiles(dir);
  await db.delete(schema.files).where(eq(schema.files.id, a.id));
  await storage().remove(a.storageKey);
  expect(await copyFiles(dir, days(POLICY.keepBackupsDays - 2))).toMatchObject({ dropped: 0 });
  expect(await kept()).toBe(2);
  // The one still in use was marked again on the way, so it stays.
  expect(await copyFiles(dir, days(POLICY.keepBackupsDays - 0.5))).toMatchObject({ dropped: 1 });
  expect((await readFile(join(dir, b.storageKey))).length).toBe(b.bytes);
});

it("says how many files the store has lost, keeps their copies, and stops when the disk is nearly full", async () => {
  const a = await one(20);
  await copyFiles(dir);
  await one(30).then((b) => storage().remove(b.storageKey));
  await storage().remove(a.storageKey);
  expect(await copyFiles(dir)).toEqual({ copied: 0, lost: 1, dropped: 0 });
  expect((await readFile(join(dir, a.storageKey))).length).toBe(a.bytes);
  await one(40);
  await expect(copyFiles(dir, new Date(), Number.MAX_SAFE_INTEGER)).rejects.toThrow("The disk is nearly full");
});

it("notices when the nightly copy of the database did not come", async () => {
  expect(await lateCopy(dir)).toBe("There is no copy of the database at all.");
  await mkdir(join(dir, "x"));
  for (const [name, hoursAgo] of [["fettle-2026-01-01.dump", 60], [".half-7", 1]] as const) {
    const at = new Date(Date.now() - hoursAgo * 3600_000);
    await writeFile(join(dir, name), "x");
    await utimes(join(dir, name), at, at);
  }
  expect(await lateCopy(dir)).toBe("The last copy of the database is 60 hours old. There should be a new one every night.");
  await writeFile(join(dir, "fettle-2026-01-03.dump"), "x");
  expect(await lateCopy(dir)).toBeNull();
});
