import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db, schema } from "@/server/db";
import { resetEnvForTests } from "@/server/env";
import { completeUpload, startUpload } from "@/server/files/service";
import { resetStorageForTests, storage } from "@/server/storage";
import { binaryStl, boxTris } from "../shapes";
import { drain, visitor, wipe } from "./world";

/** A bucket. Like a real one, it wants every request signed, and lets a signed address be used again and again until it runs out. */
const objects = new Map<string, { data: Buffer; size: number }>();
let bucket: Server, reads = 0, next: Buffer | null = null;

const S3 = { STORAGE_DRIVER: "s3", S3_REGION: "auto", S3_BUCKET: "files", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "secret" };
const before = Object.fromEntries([...Object.keys(S3), "S3_ENDPOINT"].map((k) => [k, process.env[k]]));
const configure = (values: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(values)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  resetEnvForTests();
  resetStorageForTests();
};

beforeAll(async () => {
  bucket = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://bucket"), key = decodeURIComponent(url.pathname), had = objects.get(key);
    const ours = /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/auto\/s3\/aws4_request, .*Signature=[0-9a-f]{64}$/.test(req.headers.authorization ?? "");
    // A browser may only send, only for an hour, and only the kind of file it asked for.
    const theirs = req.method === "PUT" && url.searchParams.get("X-Amz-Expires") === "3600" && /content-type/.test(url.searchParams.get("X-Amz-SignedHeaders") ?? "") && /^[0-9a-f]{64}$/.test(url.searchParams.get("X-Amz-Signature") ?? "");
    if (!ours && !theirs) return res.writeHead(403).end();
    if (req.method === "PUT") {
      const parts: Buffer[] = [];
      for await (const c of req) parts.push(c as Buffer);
      const data = Buffer.concat(parts);
      objects.set(key, { data, size: data.length });
      return res.end();
    }
    if (req.method === "DELETE") objects.delete(key);
    if (!had) return res.writeHead(404).end();
    // No upload is read this often. Without an end, a mistake here would keep the test going for good.
    if (req.method === "GET" && ++reads > 20) return res.writeHead(404).end();
    res.writeHead(200, { "content-length": had.size });
    if (req.method !== "GET") return res.end();
    // Somebody sends another file in the moment after it was read.
    if (next) objects.set(key, { data: next, size: next.length });
    next = null;
    res.end(had.data);
  });
  await new Promise<void>((done) => bucket.listen(0, "127.0.0.1", done));
});
afterAll(async () => {
  configure(before);
  bucket.close();
  await closeDb();
});
beforeEach(async () => {
  await wipe();
  objects.clear();
  reads = 0;
});

const small = binaryStl(boxTris(20.1, 10.2, 5.3)), big = binaryStl(boxTris(210, 210, 190));
const rowOf = async (id: string) => (await db.select().from(schema.files).where(eq(schema.files.id, id)))[0];

describe.each(["s3", "local"])("an upload kept in %s storage", (driver) => {
  beforeEach(() => (driver === "s3" ? s3() : configure(before)));

  /** Sends bytes the way a browser does. On our own disk the site does the writing, and may still be busy with it when the upload is finished. */
  const sent = async (v: ReturnType<typeof visitor>, filename = "clip.stl", data = small) => {
    const { id, upload } = await startUpload(v, { filename, bytes: data.length, purpose: "model" }), { storageKey, contentType } = await rowOf(id);
    const send = async (d: Buffer) => { if (driver === "s3") expect((await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(d) })).ok).toBe(true); else await storage().put(storageKey, d, contentType); };
    await send(data);
    return { id, send, storageKey };
  };

  it("cannot be swapped for another file once it has been checked", async () => {
    const v = visitor(), { id, send, storageKey } = await sent(v);
    const f = await completeUpload(v, id);
    await send(big);
    expect((await storage().get((await rowOf(id)).storageKey)).equals(small)).toBe(true);
    expect((await rowOf(id)).sha256).toBe(f.sha256);
    // Sending it again leaves nothing behind either, once the address has run out.
    await drain({ hurry: ["storage.remove"] });
    expect(await storage().size(storageKey)).toBeNull();
    expect(await storage().size((await rowOf(id)).storageKey)).toBe(small.length);
  });

  it("is finished once, even when the browser says so twice", async () => {
    const v = visitor(), { id } = await sent(v);
    const [a, b] = await Promise.all([completeUpload(v, id), completeUpload(v, id)]);
    expect([a.storageKey, a.status]).toEqual([b.storageKey, "stored"]);
    expect((await storage().get(a.storageKey)).equals(small)).toBe(true);
    expect(await db.select().from(schema.modelAnalyses)).toHaveLength(1);
  });
});

const s3 = () => configure({ ...S3, S3_ENDPOINT: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}` });

it("leaves nothing behind when two versions arrive at once", async () => {
  s3();
  const v = visitor(), { id, upload } = await startUpload(v, { filename: "clip.stl", bytes: 684, purpose: "model" });
  await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(small) });
  next = binaryStl(boxTris(20.1, 10.2, 5.4));
  const [a, b] = await Promise.all([completeUpload(v, id), completeUpload(v, id)]);
  expect(reads).toBe(2);
  expect(a.sha256).toBe(b.sha256);
  expect([...objects.keys()].filter((k) => !k.includes("incoming"))).toEqual([`/files/${a.storageKey}`]);
});

it("turns away a huge file without reading it", async () => {
  s3();
  const v = visitor(), { id, upload } = await startUpload(v, { filename: "clip.stl", bytes: 684, purpose: "model" });
  await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(small) });
  for (const o of objects.values()) o.size = 5e9;
  await expect(completeUpload(v, id)).rejects.toThrow(/The limit is/);
  expect(reads).toBe(0);
  expect((await rowOf(id)).status).toBe("rejected");
  expect(objects.size).toBe(0);
});

it("stays refused when something better is sent to the same address", async () => {
  s3();
  const v = visitor(), { id, upload } = await startUpload(v, { filename: "part.jpg", bytes: 11, purpose: "photo" });
  const send = (body: string | Buffer) => fetch(upload.url, { method: "PUT", headers: upload.headers, body: typeof body === "string" ? body : new Uint8Array(body) });
  await send("not a photo");
  await expect(completeUpload(v, id)).rejects.toThrow(/could not open that photo/);
  expect(objects.size).toBe(0);
  await send(await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).jpeg().toBuffer());
  await expect(completeUpload(v, id)).rejects.toThrow(/Please add it again/);
  expect(reads).toBe(1);
  expect([...objects.keys()].filter((k) => !k.includes("incoming"))).toEqual([]);
});

it("keeps the good version when a bad one arrives in the same moment", async () => {
  s3();
  const v = visitor(), photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).jpeg().toBuffer(), { id, upload } = await startUpload(v, { filename: "part.jpg", bytes: photo.length, purpose: "photo" });
  await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(photo) });
  next = Buffer.from("not a photo");
  const all = await Promise.allSettled([completeUpload(v, id), completeUpload(v, id)]), row = await rowOf(id), kept = [...objects.keys()].filter((k) => !k.includes("incoming"));
  // Whichever was first decides. If it was the good one, its file is there. If not, nothing is.
  if (row.status === "stored") expect(kept).toEqual([`/files/${row.storageKey}`]);
  else expect([row.status, kept, all.map((a) => a.status)]).toEqual(["rejected", [], ["rejected", "rejected"]]);
});
