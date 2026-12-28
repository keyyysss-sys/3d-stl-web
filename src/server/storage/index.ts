import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { AwsClient } from "aws4fetch";
import { env } from "../env";
import { Refused } from "../errors";

export type UploadTarget = { url: string; method: "PUT"; headers: Record<string, string> };

/** How long the file store may take, in seconds: to answer a question, and to take in or hand over a whole file. */
const QUICK = 15, WHOLE_FILE = 120;
const TOO_LARGE = "Storage read refused: the file is larger than it was a moment ago";

/** Two drivers with one shape. The browser always PUTs to whatever URL it is given. */
export interface Storage {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  /** With `most`, refuses to read anything larger. For things that come from outside. */
  get(key: string, most?: number): Promise<Buffer>;
  size(key: string): Promise<number | null>;
  /** Only where files are on our own disk: takes a file in, or hands one out, bit by bit, so that a big one is never in memory as a whole. */
  disk?: { take(key: string, from: AsyncIterable<Uint8Array>, most: number): Promise<number>; give(key: string): ReadableStream<Uint8Array>; /** How many bytes still fit. */ room(): Promise<number> };
  remove(key: string): Promise<void>;
  /** Good for one file of this kind and exactly this size. */
  uploadTarget(fileId: string, key: string, contentType: string, bytes: number): Promise<UploadTarget>;
  /** An address that hands this one file over for a minute, or null where files are on our own disk. */
  link(key: string, as: { contentType: string; disposition: string }): Promise<string | null>;
}

export const UPLOAD_MINUTES = 60;

/** Lets the browser write one named file for an hour, and nothing else. */
export function signUpload(fileId: string, expires: number): string {
  return createHmac("sha256", env().AUTH_SECRET).update(`upload:${fileId}:${expires}`).digest("base64url");
}
export function uploadAllowed(fileId: string, expires: number, sig: string): boolean {
  if (!(expires > Date.now())) return false;
  const a = Buffer.from(signUpload(fileId, expires)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

function local(): Storage {
  const root = resolve(env().STORAGE_LOCAL_DIR);
  const path = (key: string) => {
    const p = resolve(join(root, key));
    if (!p.startsWith(root + sep)) throw new Error("Bad storage key");
    return p;
  };
  return {
    async put(key, data) {
      const p = path(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, data);
    },
    async get(key, most = Infinity) {
      if (most < Infinity && (await stat(path(key))).size > most) throw new Error(TOO_LARGE);
      return readFile(path(key));
    },
    disk: {
      async take(key, from, most) {
        const p = path(key), half = `${p}.${randomUUID()}`;
        let size = 0;
        await mkdir(dirname(p), { recursive: true });
        try {
          await pipeline(from, async function* (chunks) {
            for await (const c of chunks as AsyncIterable<Uint8Array>) {
              if ((size += c.length) > most) throw new Refused("That file is too large.", 413);
              yield c;
            }
          }, createWriteStream(half));
          // Not there until all of it is, also when the same file is sent twice at the same time.
          await rename(half, p);
        } catch (e) {
          await rm(half, { force: true });
          throw e;
        }
        return size;
      },
      async room() {
        await mkdir(root, { recursive: true });
        const { bavail, bsize } = await statfs(root);
        return bavail * bsize;
      },
      give: (key) => Readable.toWeb(createReadStream(path(key))) as ReadableStream<Uint8Array>,
    },
    size: (key) => stat(path(key)).then((s) => s.size, () => null),
    remove: (key) => rm(path(key), { force: true }),
    async uploadTarget(fileId, _key, contentType) {
      const expires = Date.now() + UPLOAD_MINUTES * 60_000;
      return { url: `/api/files/${fileId}/content?expires=${expires}&sig=${signUpload(fileId, expires)}`, method: "PUT", headers: { "content-type": contentType } };
    },
    link: async () => null,
  };
}

/** Works with AWS, Cloudflare R2 and Supabase Storage, which all speak S3. */
function s3(): Storage {
  const e = env();
  const client = new AwsClient({ accessKeyId: e.S3_ACCESS_KEY_ID!, secretAccessKey: e.S3_SECRET_ACCESS_KEY!, region: e.S3_REGION, service: "s3" });
  const url = (key: string) => `${e.S3_ENDPOINT!.replace(/\/$/, "")}/${e.S3_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
  /**
   * Signs a request and sends it in its parts. Sent as one `Request`, which is what the signing library does by itself, the file becomes a
   * stream on its way through the `fetch` that Next puts in front, and buckets refuse a file whose length they are not told.
   */
  const send = async (method: string, key: string, headers: Record<string, string> = {}, body?: Buffer<ArrayBuffer>) => {
    for (let tries = 1; ; tries++) {
      const signed = await client.sign(url(key), { method, headers, body });
      const seconds = method === "GET" || method === "PUT" ? WHOLE_FILE : QUICK;
      const r = await fetch(url(key), { method, headers: signed.headers, body, cache: "no-store", signal: AbortSignal.timeout(seconds * 1000) }).catch((e: Error) => {
        throw e.name === "TimeoutError" ? new Error(`Storage gave no answer to ${method} in ${seconds} seconds`) : e;
      });
      // A bucket that is too busy says so, and is worth asking again.
      if (tries === 5 || (r.status < 500 && r.status !== 429)) return r;
      await r.body?.cancel();
      await sleep(100 * 2 ** tries);
    }
  };
  const ok = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`Storage ${what} failed with ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return r;
  };
  return {
    async put(key, data, contentType) {
      await ok(await send("PUT", key, { "content-type": contentType }, Buffer.from(data)), "write");
    },
    async get(key, most = Infinity) {
      const r = await ok(await send("GET", key), "read");
      if (Number(r.headers.get("content-length") ?? 0) > most) {
        await r.body?.cancel();
        throw new Error(TOO_LARGE);
      }
      return Buffer.from(await r.arrayBuffer());
    },
    async size(key) {
      const r = await send("HEAD", key);
      // Only this means that the file is not there. Anything else is our trouble, and nobody should hear that their upload did not finish.
      return r.status === 404 ? null : Number((await ok(r, "look")).headers.get("content-length"));
    },
    async remove(key) {
      await ok(await send("DELETE", key), "delete");
    },
    async uploadTarget(_id, key, contentType, bytes) {
      // The browser sends the length itself. Because it is signed, the store turns away a file of any other size, and nobody can fill it with files they said were small.
      const headers = { "content-type": contentType, "content-length": String(bytes) };
      const signed = await client.sign(`${url(key)}?X-Amz-Expires=${UPLOAD_MINUTES * 60}`, { method: "PUT", headers, aws: { signQuery: true, allHeaders: true } });
      return { url: signed.url, method: "PUT", headers: { "content-type": contentType } };
    },
    async link(key, as) {
      const q = new URLSearchParams({ "X-Amz-Expires": "60", "response-content-type": as.contentType, "response-content-disposition": as.disposition });
      return (await client.sign(`${url(key)}?${q}`, { aws: { signQuery: true } })).url;
    },
  };
}

let driver: Storage | undefined;
export const storage = (): Storage => (driver ??= env().STORAGE_DRIVER === "s3" ? s3() : local());
export function resetStorageForTests() {
  driver = undefined;
}
