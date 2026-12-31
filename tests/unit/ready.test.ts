import { createServer, get, request, type IncomingHttpHeaders, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ready } from "../../scripts/ready.mjs";

const PUBLIC = { "cache-control": "public, max-age=3600", etag: '"1"' };
let stop = () => {}, port = () => 0;
afterEach(() => stop());

function site(answer: RequestListener, o?: Parameters<typeof ready>[1]) {
  const next = vi.fn(answer), server = createServer(ready(next, o)).listen(0);
  stop = () => void server.close();
  port = () => (server.address() as AddressInfo).port;
  const ask = (path: string, headers = {}, method = "GET") => new Promise<{ status: number; body: string; headers: IncomingHttpHeaders }>((ok, no) => request({ port: port(), path, headers, method, agent: false }, (r) => { const parts: Buffer[] = []; r.on("data", (c) => parts.push(c)).on("end", () => { const all = Buffer.concat(parts); ok({ status: r.statusCode!, body: (r.headers["content-encoding"] === "gzip" && all.length ? gunzipSync(all) : all).toString(), headers: r.headers }); }); }).on("error", no).end());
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
  const browser = { "accept-encoding": "gzip, br", "sec-fetch-dest": "document" }, FOR_A_CDN = "public, max-age=0, s-maxage=20, stale-if-error=300";
  /** Says for whom it was made, as `src/proxy.ts` and Next answer: private, and with a cookie only for somebody who did something. */
  const page = (body = "a page", more = {}): RequestListener => (q, r) => {
    r.writeHead(200, { "cache-control": "private, no-store", "content-encoding": "gzip", vary: "rsc", ...more });
    r.end(gzipSync(`${body} for ${q.headers.cookie ?? "nobody"} at ${q.url}`));
  };

  it("draws one page for many who only look", async () => {
    const { next, ask } = site(page()), all = await Promise.all(Array.from({ length: 5 }, (_, i) => ask("/designs", { ...browser, ...(i && { cookie: `other=${i}` }) })));
    expect(next).toHaveBeenCalledOnce();
    expect(all.map((r) => r.body)).toEqual(Array(5).fill("a page for nobody at /designs"));
  });

  it("makes a page for many without the cookies of whoever came first", async () => {
    const { ask } = site(page());
    for (const cookie of ["other=1", undefined]) expect((await ask("/designs", { ...browser, ...(cookie && { cookie }) })).body).toBe("a page for nobody at /designs");
  });

  it("offers a CDN only a copy it has seen whole, and never without saying that cookies matter", async () => {
    const { ask } = site(page()), first = await ask("/designs", browser), second = await ask("/designs", browser);
    expect([first.headers["cache-control"], second.headers["cache-control"], second.headers.vary]).toEqual(["private, no-store", FOR_A_CDN, "rsc, Cookie"]);
    expect([first.headers["cdn-cache-control"], second.headers["cdn-cache-control"]]).toEqual([undefined, "max-age=20, stale-if-error=300"]);
    expect(await ask("/designs", { ...browser, "if-none-match": second.headers.etag! })).toMatchObject({ status: 304, body: "" });
  });

  it("offers a CDN nothing that an odd request could have shaped, because the CDN would show it to everybody", async () => {
    vi.stubEnv("APP_URL", "https://shop.example");
    const { ask } = site(page()), kept = async (path: string, h = {}) => { await ask(path, { ...browser, ...h }); return (await ask(path, { ...browser, ...h })).headers["cache-control"]; };
    const fine: [string, object?][] = [["/designs", { "x-forwarded-host": "shop.example", "x-forwarded-proto": "https" }], ["/designs?_rsc=abc", { rsc: "1", "sec-fetch-dest": "empty", "next-url": "/" }]];
    for (const [path, h] of fine) expect(await kept(path, h), path).toBe(FOR_A_CDN);
    const odd: [string, object?][] = [
      ["/designs", { "x-forwarded-host": "evil.example" }], ["/designs", { "x-forwarded-proto": "http" }], ["/designs", { "next-url": "/x" }], ["/designs", { "next-router-prefetch": "1" }],
      // The page itself under the address of a part of it, and a part under the address of the page.
      ["/designs?_rsc=abc"], ["/designs?_rsc=abc", { rsc: "2" }], ["/designs", { rsc: "1" }],
    ];
    for (const [path, h] of odd) expect(await kept(path, h), `${path} ${JSON.stringify(h)}`).toBe("private, no-store");
    vi.unstubAllEnvs();
  });

  it("never gives somebody with things of their own a page made for others, or theirs to others", async () => {
    const { next, ask } = site(page());
    // Somebody who did something, who signed in, who opened a private link, who chose a suburb.
    for (const cookie of ["fettle_visitor=x", "a=b; __Secure-fettle.session_token=x", "fettle_orders=x", "fettle_place=x"]) {
      next.mockClear();
      for (let i = 0; i < 2; i++) expect(await ask("/designs", { ...browser, cookie })).toMatchObject({ body: `a page for ${cookie} at /designs`, headers: { "cache-control": "private, no-store" } });
      expect(next).toHaveBeenCalledTimes(2);
    }
    expect((await ask("/designs", browser)).body).toBe("a page for nobody at /designs");
  });

  it("keeps nothing that hands out a cookie", async () => {
    const { next, ask } = site(page("a page", { "set-cookie": "fettle_visitor=1" }));
    for (let i = 0; i < 2; i++) expect((await ask("/designs", browser)).headers["cache-control"]).toBe("private, no-store");
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("draws one page for a link that was shared, whatever was added to count its clicks", async () => {
    const { next, ask } = site(page());
    for (const path of ["/designs?fbclid=1", "/designs?utm_source=x&utm_medium=y&fbclid=2", "/designs"]) expect((await ask(path, browser)).body).toBe("a page for nobody at /designs");
    expect(next).toHaveBeenCalledOnce();
    expect((await ask("/designs?q=a%20hook&gclid=3&in=home", browser)).body).toBe("a page for nobody at /designs?q=a%20hook&in=home");
  });

  it("gives a browser and a program that makes link previews the same page, with its title and picture at the top", async () => {
    const { next, ask } = site((q, r) => page(q.headers["user-agent"])(q, r)), said = await Promise.all(["Mozilla/5.0 Chrome/140", "WhatsApp/2.0", "Googlebot/2.1"].map((a) => ask("/designs", { ...browser, "user-agent": a })));
    expect(next).toHaveBeenCalledOnce();
    expect(new Set(said.map((r) => r.body))).toEqual(new Set(["facebookexternalhit/1.1 for nobody at /designs"]));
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

  it("asks every time for pages that are somebody's", async () => {
    const { next, ask } = site(page()), asked: [string, object?][] = [["/account"], ["/orders/abc"], ["/bag"], ["/admin"], ["/signin"], ["/p/abc"], ["/designs", { "accept-encoding": "br" }], ["/designs/hook/edit"]];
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

describe("when more people come than the site can draw pages for", () => {
  const mine = { "accept-encoding": "gzip", cookie: "fettle_visitor=x" };
  /** Pages stay unfinished until `finish` is called, once for each. */
  function slow(o: { atOnce: number; line: number }) {
    const open: { url: string; end: () => void }[] = [], s = site((q, r) => { open.push({ url: `${q.method} ${q.url}`, end: () => { r.writeHead(200, { "cache-control": "private, no-store" }); r.end("done"); } }); }, o);
    const started = async (n: number) => { await vi.waitFor(() => expect(s.next).toHaveBeenCalledTimes(n)); return open.map((x) => x.url); };
    return { ...s, open, started };
  }

  it("draws a few at a time, and lets those go first who do something", async () => {
    const { ask, open, started } = slow({ atOnce: 2, line: 10 }), all = [ask("/bag?1", mine), ask("/bag?2", mine)];
    await started(2);
    all.push(ask("/bag?3", mine));
    await new Promise((r) => setTimeout(r, 30));
    all.push(ask("/bag?4", mine, "POST"));
    // Payments, uploads and files never stand in line.
    all.push(ask("/api/stripe/webhook", {}, "POST"), ask("/_next/static/a.js"));
    await started(4);
    await new Promise((r) => setTimeout(r, 30));
    for (let i = 0; i < 6; i++) { await started(Math.max(4, Math.min(6, i + 4))); open[i].end(); }
    expect((await Promise.all(all)).map((r) => r.status)).toEqual(Array(6).fill(200));
    expect(open.slice(4).map((x) => x.url)).toEqual(["POST /bag?4", "GET /bag?3"]);
  });

  it("says so when the line is full, and never to a page that is open or to somebody who pays", async () => {
    const { next, ask, open, started } = slow({ atOnce: 1, line: 1 }), first = ask("/bag", mine);
    await started(1);
    const second = ask("/bag", mine);
    await new Promise((r) => setTimeout(r, 30));
    const said = await ask("/bag", mine);
    expect(said).toMatchObject({ status: 503, headers: { "cache-control": "no-store", "retry-after": expect.stringMatching(/^(1\d|2[0-4])$/) } });
    expect(said.body).toContain("More people are here than we can serve at once");
    const others = [ask("/bag?_rsc=1", { ...mine, rsc: "1" }), ask("/bag", mine, "POST")];
    await new Promise((r) => setTimeout(r, 30));
    for (let i = 0; i < 4; i++) { await started(i + 1); open[i].end(); }
    expect((await Promise.all([first, second, ...others])).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(next).toHaveBeenCalledTimes(4);
  });

  it("does not wait for ever for one that hangs, or draw for somebody who left", async () => {
    const { ask, next, started, open } = slow({ atOnce: 1, line: 5 }), stuck = ask("/bag?stuck", mine);
    await started(1);
    const gone = get({ port: port(), path: "/bag?gone", headers: mine, agent: false });
    gone.on("error", () => {});
    await new Promise((r) => setTimeout(r, 30));
    gone.destroy();
    const last = ask("/bag?last", mine);
    expect(await started(2)).toEqual(["GET /bag?stuck", "GET /bag?last"]);
    open.forEach((x) => x.end());
    await Promise.all([stuck, last]);
    expect(next).toHaveBeenCalledTimes(2);
  });
});

it("says that a broken web address is broken, without asking Next", async () => {
  const { next, ask } = site((_q, r) => { r.writeHead(200, { "content-type": "text/plain" }); r.end("fine"); });
  for (const path of ["/designs/%E0%A4%A", "/%", "/%zz?a=b", "/%ff"]) expect([path, (await ask(path)).status]).toEqual([path, 400]);
  expect(next).not.toHaveBeenCalled();
  for (const path of ["/designs/caf%C3%A9", "/designs?q=%", "/"]) expect([path, (await ask(path)).status]).toEqual([path, 200]);
});
