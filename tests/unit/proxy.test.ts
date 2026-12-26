import { build } from "esbuild";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";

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
