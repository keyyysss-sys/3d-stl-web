import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AwsV4Signer } from "aws4fetch";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { copyFiles } from "@/server/copies";
import { closeDb, db, schema } from "@/server/db";
import { resetEnvForTests } from "@/server/env";
import { completeUpload, linkTo, startUpload } from "@/server/files/service";
import { resetStorageForTests, storage } from "@/server/storage";
import { binaryStl, boxTris } from "../shapes";
import { drain, visitor, wipe } from "./world";

/** Next puts a `fetch` of its own in front. It builds a `Request` again from its parts, and the file in it becomes a stream without a length. */
const plain = globalThis.fetch;
const likeNext: typeof fetch = (input, init) => plain(input instanceof Request ? new Request(input.url, { method: input.method, headers: input.headers, body: input.body, duplex: "half" } as RequestInit) : input, init);

/** A bucket. Like a real one, it wants every request signed and every file's length up front, and lets a signed address be used again and again until it runs out. */
/** Works the signature out again from what really arrived, the way a real store does. A header that was signed and is now different spoils it. */
async function signedFor(url: URL, method: string, headers: Record<string, string | undefined>): Promise<boolean> {
  const [bare, q] = [new URL(url), url.searchParams];
  for (const k of ["Algorithm", "Credential", "Date", "SignedHeaders", "Signature"]) bare.searchParams.delete(`X-Amz-${k}`);
  const names = (q.get("X-Amz-SignedHeaders") ?? "").split(";").filter((n) => n !== "host");
  const again = new AwsV4Signer({ method, url: bare.href, headers: Object.fromEntries(names.map((n) => [n, headers[n] ?? ""])), accessKeyId: "id", secretAccessKey: "secret", region: "auto", service: "s3", signQuery: true, allHeaders: true, datetime: q.get("X-Amz-Date")! });
  return (await again.sign()).url.searchParams.get("X-Amz-Signature") === q.get("X-Amz-Signature");
}
const objects = new Map<string, { data: Buffer; size: number }>();
let bucket: Server, reads = 0, next: Buffer | null = null;
/** Nobody gets the file before this many have asked for it, so that they are at it at the same time. */
let together = 1;
const held: (() => void)[] = [];

const S3 = { STORAGE_DRIVER: "s3", S3_REGION: "auto", S3_BUCKET: "files", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "secret" };
const before = Object.fromEntries([...Object.keys(S3), "S3_ENDPOINT"].map((k) => [k, process.env[k]]));
const configure = (values: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(values)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  resetEnvForTests();
  resetStorageForTests();
};

beforeAll(async () => {
  vi.stubGlobal("fetch", likeNext);
  bucket = createServer(async (req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`), key = decodeURIComponent(url.pathname), had = objects.get(key);
    const ours = /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/auto\/s3\/aws4_request, .*Signature=[0-9a-f]{64}$/.test(req.headers.authorization ?? "");
    // A browser may send one file, for an hour, and only the kind it asked for. Or fetch one, for a minute.
    const q = (name: string) => url.searchParams.get(name) ?? "", signed = url.searchParams.has("X-Amz-Signature") && (await signedFor(url, req.method!, req.headers as Record<string, string>));
    const theirs = signed && (req.method === "PUT" ? q("X-Amz-Expires") === "3600" && /content-length;content-type/.test(q("X-Amz-SignedHeaders")) : req.method === "GET" && q("X-Amz-Expires") === "60");
    if (!ours && !theirs) { req.resume(); return res.writeHead(403).end(); }
    if (req.method === "PUT") {
      if (req.headers["content-length"] === undefined) return res.writeHead(411).end("MissingContentLength");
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
    res.writeHead(200, { "content-length": had.size, "content-type": q("response-content-type") || "application/octet-stream", "content-disposition": q("response-content-disposition") || "inline" });
    if (req.method !== "GET") return res.end();
    // Somebody sends another file in the moment after it was read.
    if (reads < together) await new Promise<void>((go) => held.push(go));
    else held.splice(0).forEach((go) => go());
    if (next) objects.set(key, { data: next, size: next.length });
    next = null;
    res.end(had.data);
  });
  await new Promise<void>((done) => bucket.listen(0, "127.0.0.1", done));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  configure(before);
  bucket.close();
  await closeDb();
});
beforeEach(async () => {
  await wipe();
  objects.clear();
  [reads, together] = [0, 1];
});

const small = binaryStl(boxTris(20.1, 10.2, 5.3)), other = binaryStl(boxTris(210, 210, 190));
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
    await send(other);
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

  it("is copied for the day the store loses it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fettle-copies-")), v = visitor(), [a, b] = [await sent(v), await sent(v, "tray.stl", other)];
    for (const { id } of [a, b]) await completeUpload(v, id);
    const [kept, gone] = [await rowOf(a.id), await rowOf(b.id)];
    await storage().remove(gone.storageKey);
    expect(await copyFiles(dir)).toEqual({ copied: 1, lost: 1, dropped: 0 });
    expect((await readFile(join(dir, kept.storageKey))).equals(small)).toBe(true);
    await rm(dir, { recursive: true });
  });
});

const s3 = () => configure({ ...S3, S3_ENDPOINT: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}` });

it("does not tell somebody that their upload did not finish when it is our store that is broken", async () => {
  s3();
  const v = visitor(), { id, upload } = await startUpload(v, { filename: "clip.stl", bytes: small.length, purpose: "model" });
  await expect(completeUpload(v, id)).rejects.toThrow("The upload did not finish. Please try again."); // nothing was sent
  await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(small) });
  configure({ ...S3, S3_ENDPOINT: process.env.S3_ENDPOINT, S3_ACCESS_KEY_ID: "wrong" });
  await expect(completeUpload(v, id)).rejects.toThrow("Storage look failed with 403");

  // One that takes the call and never answers must not keep anybody, or the worker, waiting for it.
  const silent = createServer(() => {}), soon = AbortSignal.timeout.bind(AbortSignal), limits: number[] = [];
  const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => { limits.push(ms); return soon(50); });
  try {
    await new Promise<void>((up) => silent.listen(0, "127.0.0.1", up));
    configure({ ...S3, S3_ENDPOINT: `http://127.0.0.1:${(silent.address() as AddressInfo).port}` });
    await expect(completeUpload(v, id)).rejects.toThrow("Storage gave no answer to HEAD in 15 seconds");
    await expect(storage().get("x")).rejects.toThrow("Storage gave no answer to GET in 120 seconds");
    expect(limits).toEqual([15_000, 120_000]);
  } finally {
    spy.mockRestore();
    silent.closeAllConnections();
    silent.close();
  }
  s3();
  expect((await completeUpload(v, id)).status).toBe("stored");
});

it("leaves nothing behind when two versions arrive at once", async () => {
  s3();
  const v = visitor(), { id, upload } = await startUpload(v, { filename: "clip.stl", bytes: 684, purpose: "model" });
  await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(small) });
  together = 2;
  next = binaryStl(boxTris(20.1, 10.2, 5.4));
  const [a, b] = await Promise.all([completeUpload(v, id), completeUpload(v, id)]);
  expect(reads).toBe(2);
  expect(a.sha256).toBe(b.sha256);
  expect([...objects.keys()].filter((k) => !k.includes("incoming"))).toEqual([`/files/${a.storageKey}`]);
});

it("takes only a file of the size that was asked for, so nobody fills the store with files they said were small", async () => {
  s3();
  const { upload } = await startUpload(visitor(), { filename: "clip.stl", bytes: small.length, purpose: "model" });
  const send = async (body: Buffer) => (await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(body) })).status;
  expect(await send(Buffer.concat([small, Buffer.alloc(5_000_000)]))).toBe(403);
  expect(objects.size).toBe(0);
  expect(await send(small)).toBe(200);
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
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).jpeg().toBuffer();
  const v = visitor(), { id, upload } = await startUpload(v, { filename: "part.jpg", bytes: photo.length, purpose: "photo" });
  const send = async (body: Buffer) => expect((await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(body) })).ok).toBe(true);
  await send(Buffer.alloc(photo.length, "not a photo"));
  await expect(completeUpload(v, id)).rejects.toThrow(/could not open that photo/);
  expect(objects.size).toBe(0);
  await send(photo);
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

it("lets the bucket hand over a big file itself, for a minute and as a download", async () => {
  s3();
  const v = visitor(), data = binaryStl(Array.from({ length: 7500 }, () => boxTris(20, 10, 5)).flat()), { id, upload } = await startUpload(v, { filename: "Zoë's bracket.stl", bytes: data.length, purpose: "model" });
  await fetch(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(data) });
  const f = await completeUpload(v, id), link = await linkTo(f), got = await fetch(link!);
  expect([got.status, got.headers.get("content-type"), got.headers.get("content-disposition")]).toEqual([200, "model/stl", "attachment; filename=\"Zo_'s bracket.stl\"; filename*=UTF-8''Zo%C3%AB%27s%20bracket.stl"]);
  expect(Buffer.from(await got.arrayBuffer()).equals(data)).toBe(true);
  // Without the signature the address is worth nothing.
  expect((await fetch(link!.split("?")[0])).status).toBe(403);
  // Small files and pictures still come from the site, and so does everything that is on our own disk.
  expect(await linkTo({ ...f, bytes: 4 * 1024 * 1024 })).toBeNull();
  expect(await linkTo({ ...f, contentType: "image/jpeg" })).toBeNull();
  configure(before);
  expect(await linkTo(f)).toBeNull();
});
