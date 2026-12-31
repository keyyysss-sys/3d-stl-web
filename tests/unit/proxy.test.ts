import { build } from "esbuild";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "@/proxy";

const ID = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b";
const picture = (url: string) => proxy(new NextRequest(`https://shop.example/_next/image?url=${encodeURIComponent(url)}&w=640&q=75`, { headers: { cookie: "a=b" } }));
const answers = (status: number) => { const f = vi.fn<typeof fetch>(async () => new Response(null, { status })); vi.stubGlobal("fetch", f); return f; };

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("loads nothing but Next itself, because some hosts run it where the database driver cannot load", async () => {
  const { metafile } = await build({ entryPoints: ["src/proxy.ts"], bundle: true, write: false, metafile: true, packages: "external", format: "esm", logLevel: "silent" });
  const packages = Object.values(metafile.inputs).flatMap((i) => i.imports.filter((x) => x.external).map((x) => x.path));
  expect([...new Set(packages)]).toEqual(["next/server"]);
});

it("resizes an uploaded picture only while anybody may open it", async () => {
  vi.stubEnv("PORT", "");
  const asked = answers(204);
  expect((await picture(`/api/files/${ID}`)).status).toBe(200);
  expect(String(asked.mock.calls[0][0])).toBe(`https://shop.example/api/files/${ID}/open`);
  // A page that asks people to sign in, a missing file and a broken server are all a no.
  for (const status of [200, 302, 401, 404, 500]) {
    answers(status);
    expect((await picture(`/api/files/${ID}`)).status).toBe(404);
  }
  // So is no answer at all.
  vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
  expect((await picture(`/api/files/${ID}`)).status).toBe(404);
});

it("asks its own server directly where there is one, and passes no cookies on", async () => {
  vi.stubEnv("PORT", "3000");
  const asked = answers(204);
  await picture(`/api/files/${ID}`);
  expect(String(asked.mock.calls[0][0])).toBe(`http://127.0.0.1:3000/api/files/${ID}/open`);
  expect(asked.mock.calls[0][1]?.headers).toEqual({});
});

it("needs no question for our own pictures, and refuses any other address", async () => {
  const asked = answers(204);
  expect((await picture("/renders/hook.webp")).status).toBe(200);
  for (const url of ["https://elsewhere.example/a.png", "/api/files/../health", "/img/a.png", ""]) expect((await picture(url)).status).toBe(404);
  expect(asked).not.toHaveBeenCalled();
});

it("gives a browser a number the first time it does something, and somebody who only looks nothing at all", async () => {
  const ID2 = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5c", said = async (method: string, path: string, cookie = "") => {
    const r = await proxy(new NextRequest(`https://shop.example${path}`, { method, headers: { cookie } }));
    return { gets: r.headers.getSetCookie().map((c) => c.replace(/=[\da-f-]{36}.*?(Max-Age=\d+).*/, "=id; $1")), sees: (r.headers.get("x-middleware-request-cookie") ?? "as it was").replace(/=[\da-f-]{36}/, "=id"), keep: r.headers.get("cache-control") };
  };
  for (const method of ["GET", "HEAD"]) expect(await said(method, "/designs")).toEqual({ gets: [], sees: "as it was", keep: null });
  expect(await said("POST", "/designs/hook")).toEqual({ gets: ["fettle_visitor=id; Max-Age=31536000"], sees: "fettle_visitor=id", keep: "private, no-store" });
  expect(await said("POST", "/designs/hook", `fettle_visitor=${ID2}`)).toEqual({ gets: [], sees: "as it was", keep: null });
  // A number somebody made up opens nothing.
  expect((await said("GET", "/designs", "a=b; fettle_visitor=' or 1=1")).sees).toBe("a=b");
});

it("runs none of the functions that only our own pages may call, whatever address they are sent to", async () => {
  const press = async (id: string, path = "/designs") => (await proxy(new NextRequest(`https://shop.example${path}`, { method: "POST", headers: { "next-action": id } }))).status;
  // Next marks a function whose answers it keeps with the first bit. A button on a page never has it.
  for (const first of ["8", "9", "a", "c", "f", "C", "F"]) expect([first, await press(first + "0".repeat(41))]).toEqual([first, 404]);
  for (const first of ["0", "4", "6", "7"]) expect([first, await press(first + "0".repeat(41))]).toEqual([first, 200]);
  // The rest of the site skips files, but a button can be sent to any address.
  const reaches = (path: string, headers: Record<string, string> = {}) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: `https://shop.example${path}`, headers });
  for (const path of ["/designs", "/a.png", "/api/files/x", "/_next/static/a.js"]) expect([path, reaches(path, { "next-action": "80" })]).toEqual([path, true]);
  expect([reaches("/designs"), reaches("/a.png"), reaches("/api/files/x")]).toEqual([true, false, false]);
});

describe("a site that lacks a setting it cannot run without", () => {
  const visit = (path: string) => proxy(new NextRequest(`https://shop.example${path}`));
  const live = (set: Record<string, string>) => {
    vi.stubEnv("NODE_ENV", "production");
    for (const k of ["APP_URL", "AUTH_SECRET", "DATABASE_URL", "STORAGE_DRIVER", "S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) vi.stubEnv(k, set[k] ?? "");
  };
  const basics = { APP_URL: "https://shop.example", AUTH_SECRET: "x".repeat(40), DATABASE_URL: "postgres://somewhere/fettle" };
  const listed = async (res: Response) => [...(await res.text()).matchAll(/<li><code>(.*?)<\/code>/g)].map((m) => m[1]);

  it("says which one, on every page, and is not remembered by anybody", async () => {
    live({ APP_URL: basics.APP_URL });
    const res = await visit("/designs");
    expect([res.status, res.headers.get("cache-control"), res.headers.get("content-security-policy")]).toEqual([503, "no-store", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"]);
    expect(await listed(res)).toEqual(["AUTH_SECRET", "DATABASE_URL"]);
    const api = await visit("/api/localities?q=coburg");
    expect([api.status, await api.json()]).toEqual([503, { error: "The site is not open yet." }]);
  });

  it("stays closed without HTTPS, and with a secret that everybody can read in our code", async () => {
    live({ ...basics, APP_URL: "http://shop.example" });
    expect(await listed(await visit("/designs"))).toEqual(["APP_URL with https://"]);
    live({ ...basics, APP_URL: "http://localhost.shop.example", AUTH_SECRET: "for-trying-the-site-on-your-own-computer-only" });
    expect(await listed(await visit("/designs"))).toEqual(["APP_URL with https://", "AUTH_SECRET of your own"]);
    live({ ...basics, APP_URL: "http://localhost:3000", AUTH_SECRET: "for-trying-the-site-on-your-own-computer-only" });
    expect((await visit("/designs")).status).toBe(200);
  });

  it("opens once they are all there", async () => {
    live(basics);
    expect((await visit("/designs")).status).toBe(200);
  });

  it("asks for a bucket where nothing written to disk is kept", async () => {
    live(basics);
    vi.stubGlobal("Netlify", {});
    expect(await listed(await visit("/"))).toEqual(["STORAGE_DRIVER=s3", "S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]);
    live({ ...basics, STORAGE_DRIVER: "s3", S3_ENDPOINT: "https://bucket.example", S3_BUCKET: "files", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "secret" });
    expect((await visit("/")).status).toBe(200);
  });

  it("leaves people who are working on the code alone", async () => {
    live({});
    vi.stubEnv("NODE_ENV", "development");
    expect((await visit("/")).status).toBe(200);
  });
});
