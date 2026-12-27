import { createServer, get, type IncomingHttpHeaders, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ready } from "../../scripts/ready.mjs";

const PUBLIC = { "cache-control": "public, max-age=3600", etag: '"1"' };
let stop = () => {};
afterEach(() => stop());

function site(answer: RequestListener, o?: { now?: () => number; most?: number; changedAt?: () => number }) {
  const next = vi.fn(answer), server = createServer(ready(next, o)).listen(0);
  stop = () => void server.close();
  const ask = (path: string, headers = {}) => new Promise<{ status: number; body: string; headers: IncomingHttpHeaders }>((ok, no) => get({ port: (server.address() as AddressInfo).port, path, headers, agent: false }, (r) => { const parts: Buffer[] = []; r.on("data", (c) => parts.push(c)).on("end", () => { const all = Buffer.concat(parts); ok({ status: r.statusCode!, body: (r.headers["content-encoding"] === "gzip" && all.length ? gunzipSync(all) : all).toString(), headers: r.headers }); }); }).on("error", no));
  return { next, ask };
}

describe("files", () => {
  it("asks for a script once, and gives everybody the same answer", async () => {
    const { next, ask } = site((_q, r) => { r.writeHead(200, { ...PUBLIC, "content-type": "text/javascript" }); r.write("let a"); r.end(" = 1;"); });
    const { date: _d, "transfer-encoding": _t, ...first } = (await ask("/_next/static/a.js")).headers, again = await ask("/_next/static/a.js");
    expect(again).toMatchObject({ status: 200, body: "let a = 1;", headers: { ...first, "content-length": "10" } });
    expect(await ask("/_next/static/a.js", { "if-none-match": '"1"' })).toMatchObject({ status: 304, body: "" });
    expect(next).toHaveBeenCalledOnce();
  });

  it("keeps apart what differs: the format of a picture, and whether it may be packed", async () => {
    const { next, ask } = site((q, r) => { r.writeHead(200, PUBLIC); r.end(`${q.headers.accept} ${q.headers["accept-encoding"]}`); }), at = "/_next/image?url=%2Frenders%2Fhook.webp&w=640&q=75";
    for (let i = 0; i < 2; i++) for (const h of [{ accept: "image/webp" }, { accept: "image/png" }, { accept: "image/png", "accept-encoding": "gzip" }]) expect((await ask(at, h)).body).toBe(`${h.accept} ${h["accept-encoding"]}`);
    expect(next).toHaveBeenCalledTimes(3);
  });

  it("keeps nothing that is private, uploaded, missing, part of a file or not a file", async () => {
    const { next, ask } = site((q, r) => {
      r.statusCode = q.url!.includes("gone") ? 404 : 200;
      for (const [k, v] of Object.entries({ ...PUBLIC, ...(q.url!.includes("mine") && { "cache-control": "private" }), ...(q.url!.includes("cookie") && { "set-cookie": "a=b" }) })) r.setHeader(k, v);
      if (q.url!.includes("sneaky")) r.writeHead(200, { "set-cookie": "a=b" });
      if (q.url!.includes("list")) r.writeHead(200, ["set-cookie", "a=b"]);
      r.end("x");
    });
    const asked: [string, object?][] = [["/img/mine.png"], ["/img/cookie.png"], ["/img/sneaky.png"], ["/img/list.png"], ["/img/gone.png"], ["/img/a.png", { range: "bytes=0-1" }], ["/img/a.png?x=1"], ["/designs"], ["/api/files/1"], ["/_next/image?url=%2Fapi%2Ffiles%2F1&w=640&q=75"], ["/img/../api/files/1?a"]];
    for (const [path, headers] of [...asked, ...asked]) await ask(path, headers);
    expect(next).toHaveBeenCalledTimes(asked.length * 2);
  });

  it("looks again after an hour, and lets go of the file used longest ago when it is full", async () => {
    let now = 0;
    const { next, ask } = site((_q, r) => { r.writeHead(200, PUBLIC); r.end("12345"); }, { now: () => now, most: 60 }), times = async (path: string) => { next.mockClear(); await ask(path); return next.mock.calls.length; };
    expect([await times("/img/a"), await times("/img/b"), await times("/img/a"), await times("/img/c")]).toEqual([1, 1, 0, 1]);
    expect([await times("/img/a"), await times("/img/b")]).toEqual([0, 1]);
    now = 3600_000;
    expect(await times("/img/b")).toBe(1);
  });
});

describe("pages", () => {
  const looking = "fettle_visitor=11111111-1111-4111-8111-111111111111; fettle_new=1", browser = { "accept-encoding": "gzip, br", "sec-fetch-dest": "document" };
  /** Says for whom it was made, and gives a newcomer an id as `src/proxy.ts` does. */
  const page = (body = "a page"): RequestListener => (q, r) => {
    const cookies = q.headers.cookie?.includes("fettle_visitor") ? [] : ["fettle_visitor=22222222-2222-4222-8222-222222222222; Path=/", "fettle_new=1; Path=/"];
    r.writeHead(200, { "cache-control": "private, no-store", "content-encoding": "gzip", ...(cookies.length && { "set-cookie": cookies }) });
    r.end(gzipSync(`${body} for ${q.headers.cookie ?? "nobody"}`));
  };

  it("draws one page for many newcomers, and gives each an id of their own", async () => {
    const { next, ask } = site(page()), all = await Promise.all(Array.from({ length: 5 }, () => ask("/designs", browser))), ids = all.map((r) => r.headers["set-cookie"]![0]);
    expect(next).toHaveBeenCalledOnce();
    expect(all.map((r) => r.body)).toEqual(Array(5).fill("a page for nobody"));
    expect(new Set(ids).size).toBe(5);
    expect(ids.every((c) => /^fettle_visitor=[\da-f-]{36}; Path=\/$/.test(c))).toBe(true);
    expect(all[4].headers["cache-control"]).toBe("private, no-store");
  });

  it("gives the same page to everybody who has only looked, and never to anybody else", async () => {
    const { next, ask } = site(page());
    await ask("/designs", { ...browser, cookie: looking });
    await ask("/designs", { ...browser, cookie: looking.replace(/1/g, "3").replace("new=3", "new=1") + "; other=x" });
    expect(next).toHaveBeenCalledOnce();
    // Somebody who did something, who signed in, who opened a private link, who chose a suburb.
    for (const cookie of ["fettle_visitor=x", `${looking}; __Secure-fettle.session_token=x`, `${looking}; fettle_orders=x`, `${looking}; fettle_place=x`]) {
      next.mockClear();
      for (let i = 0; i < 2; i++) expect((await ask("/designs", { ...browser, cookie })).body).toBe(`a page for ${cookie}`);
      expect(next).toHaveBeenCalledTimes(2);
    }
  });

  it("keeps apart every shape in which a page goes out", async () => {
    const { next, ask } = site(page()), shapes = [{}, { rsc: "1", "sec-fetch-dest": "empty" }, { rsc: "1", "sec-fetch-dest": "empty", "next-url": "/" }, { rsc: "1", "sec-fetch-dest": "empty", "next-router-prefetch": "1" }, { host: "other.example" }];
    for (let i = 0; i < 2; i++) for (const s of shapes) await ask("/designs", { ...browser, ...s });
    expect(next).toHaveBeenCalledTimes(shapes.length);
  });

  it("is as quick for an iPhone from before iOS 16.4, which does not say what it wants a page for", async () => {
    const { next, ask } = site(page());
    for (let i = 0; i < 3; i++) await ask("/designs", { "accept-encoding": "gzip" });
    expect(next).toHaveBeenCalledOnce();
  });

  it("asks every time for pages that are somebody's, and for robots", async () => {
    const { next, ask } = site(page()), asked: [string, object?][] = [["/account"], ["/orders/abc"], ["/bag"], ["/admin"], ["/signin"], ["/p/abc"], ["/designs", { "user-agent": "Googlebot/2.1" }], ["/designs", { "accept-encoding": "br" }], ["/designs/hook/edit"]];
    for (const [path, h] of [...asked, ...asked]) await ask(path, { ...browser, ...h });
    expect(next).toHaveBeenCalledTimes(asked.length * 2);
  });

  it("draws it again after 20 seconds, and at once when a design was taken down", async () => {
    let now = 1000, changed = 0;
    const { next, ask } = site(page(), { now: () => now, changedAt: () => changed }), times = async () => { next.mockClear(); await ask("/designs", browser); return next.mock.calls.length; };
    expect([await times(), await times()]).toEqual([1, 0]);
    now = 5000; changed = 5000;
    expect(await times()).toBe(1);
    now = 5001;
    expect([await times(), await times()]).toEqual([1, 0]);
    now = 25_001;
    expect(await times()).toBe(1);
  });

  it("does not pass on a page in which something went wrong", async () => {
    const { next, ask } = site(page('<script>$RX("B:1","123")</script>'));
    for (let i = 0; i < 2; i++) await ask("/designs", browser);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
