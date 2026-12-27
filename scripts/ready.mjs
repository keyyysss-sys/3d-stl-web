import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";

/**
 * Hands out again what was just made for somebody else, where everybody gets the same. It stands in front of Next, which would do all the
 * work again: about 2 ms for each script and picture, and 15 to 25 ms for a page. A visit asks for dozens of files and a few pages.
 */
const FILES = /^\/(?:_next\/static|img|renders)\/[^?]+$|^\/_next\/image\?url=%2Frenders%2F[\w%.-]+&w=\d+&q=\d+(?:&dpl=[\w-]+)?$/;
/** Pages that look the same to everybody who has done nothing here yet. */
const PAGES = /^\/(?:(?:designs|printers|designers)(?:\/[\w-]+)?|into\/[\w-]+|how-it-works|sell|offer-design|sell-designs|licences|prohibited|terms|privacy|upload)?(?:\?|$)/;
/** Some of these get a page in another shape, with everything a preview needs at the top. */
const ROBOT = /bot|crawl|spider|preview|facebook|slurp/i;
/** What Next looks at to decide which part of a page to send, and what decides the page's security headers. */
const DIFFERS = ["host", "x-forwarded-host", "x-forwarded-proto", "sec-fetch-dest", "rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url"];
/** What belongs to one connection or one moment. */
const NOT_KEPT = ["connection", "keep-alive", "transfer-encoding", "date", "content-length"];

const HOUR = 3600_000, ONE = 1024 * 1024, ALL = 96 * ONE;
/** How long a page is good for, and how long the old one may still go out while a new one is made. */
const FRESH = 20_000, OLD = 60_000;

/**
 * `fettle_new` is there until somebody does something, see `src/proxy.ts`. Anybody with another cookie of ours, or without that one, may have a
 * bag, an order or an account, and gets a page of their own. A first visit has no cookies of ours at all.
 */
function whose(req) {
  const ours = (req.headers.cookie ?? "").split(/;\s*/).map((c) => c.split("=")[0]).filter((name) => name.includes("fettle")).sort().join();
  return ours === "" ? "first" : ours === "fettle_new,fettle_visitor" ? "looking" : null;
}

function kindOf(req) {
  if (req.method !== "GET" || req.headers.range) return null;
  const zip = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  if (FILES.test(req.url)) {
    // The same picture goes out in another format to a browser that takes it.
    const formats = req.url.startsWith("/_next/image") && ["avif", "webp"].filter((f) => (req.headers.accept ?? "").includes(`image/${f}`));
    return { key: `${req.url} ${zip} ${formats}`, page: false, fresh: HOUR, old: HOUR };
  }
  const who = whose(req);
  if (!who || !zip || !PAGES.test(req.url) || ![undefined, "document", "empty"].includes(req.headers["sec-fetch-dest"]) || ROBOT.test(req.headers["user-agent"] ?? "")) return null;
  const key = JSON.stringify([who, req.url, ...DIFFERS.map((h) => req.headers[h] ?? 0)]);
  return key.length < 8000 ? { key, page: true, fresh: FRESH, old: OLD } : null;
}

/** Whether something went wrong in one part of a page while the rest of it was sent. The next person should not get that. */
const broken = (body) => /\$RX\("|(?:^|\n)[\da-f]+:E\{"digest"/.test(gunzipSync(body).toString());

/**
 * Wraps whatever answers requests. `changedAt` says when a design, a maker or a designer last changed.
 * @param {import("node:http").RequestListener} answer
 * @param {{ now?: () => number; most?: number; changedAt?: () => number }} [options]
 */
export function ready(answer, { now = Date.now, most = ALL, changedAt = () => 0 } = {}) {
  /** @type {Map<string, { at: number; headers: Record<string, any>; body: Buffer }>} */
  const kept = new Map();
  /** @type {Map<string, Promise<void>>} */
  const making = new Map();
  let bytes = 0;
  const weight = (key) => key.length + (kept.get(key)?.body.length ?? 0);
  const drop = (key) => { if (kept.has(key)) bytes -= weight(key); kept.delete(key); };

  function send(req, res, { headers, body }) {
    const same = headers.etag && (req.headers["if-none-match"] ?? "").split(/,\s*/).includes(headers.etag);
    // Everybody gets an id of their own, in the place of the one this was made with.
    const id = randomUUID(), cookies = headers["set-cookie"]?.map((c) => c.replace(/^(fettle_visitor=)[^;]*/, `$1${id}`));
    res.writeHead(same ? 304 : 200, { ...headers, ...(cookies && { "set-cookie": cookies }), ...(!same && { "content-length": body.length }) });
    res.end(same ? undefined : body);
  }

  /** Lets Next answer, and keeps a copy of what it said. */
  function make(req, res, { key, page }) {
    const parts = [], { write, end, writeHead } = res;
    let size = 0;
    const note = (part, encoding) => {
      if (part == null || typeof part === "function") return;
      size += part.length;
      if (size <= ONE) parts.push(Buffer.from(part, typeof encoding === "string" ? encoding : undefined));
    };
    // Headers given in one go are not among `getHeaders()`, and a cookie could be one of them.
    res.writeHead = function (status, ...rest) {
      const given = rest.find((x) => x && typeof x === "object");
      if (Array.isArray(given)) size = Infinity;
      else for (const [k, v] of Object.entries(given ?? {})) if (v !== undefined) res.setHeader(k, v);
      return writeHead.call(this, status, ...(Array.isArray(given) ? rest : rest.filter((x) => typeof x === "string")));
    };
    res.write = function (part, ...rest) { note(part, rest[0]); return write.call(this, part, ...rest); };
    res.end = function (part, ...rest) { note(part, rest[0]); return end.call(this, part, ...rest); };
    const at = now();
    // Not before all of it has gone out: somebody who leaves halfway leaves half a page.
    const over = new Promise((done) => res.once("finish", () => {
      const headers = Object.fromEntries(Object.entries(res.getHeaders()).filter(([k]) => !NOT_KEPT.includes(k))), cookies = [headers["set-cookie"] ?? []].flat();
      // Something with any other cookie in it was meant for one person.
      const good = page ? headers["content-encoding"] === "gzip" && cookies.every((c) => /^fettle_(?:visitor|new)=/.test(c)) : !cookies.length && /\bpublic\b/.test(String(headers["cache-control"]));
      const body = Buffer.concat(parts);
      if (res.statusCode === 200 && size <= ONE && good && !(page && broken(body))) {
        drop(key);
        kept.set(key, { at, headers: { ...headers, ...(cookies.length && { "set-cookie": cookies }) }, body });
        bytes += weight(key);
        while (bytes > most) drop(kept.keys().next().value);
      }
      done();
    }).once("close", done));
    making.set(key, over.then(() => { if (making.get(key) === mine) making.delete(key); }));
    const mine = making.get(key);
    return answer(req, res);
  }

  return (req, res) => {
    const kind = kindOf(req);
    if (!kind) return answer(req, res);
    const copy = () => { const c = kept.get(kind.key); return c && (!kind.page || c.at > changedAt()) ? { c, age: now() - c.at } : null; }, one = copy(), busy = making.get(kind.key);
    if (one && one.age < (busy ? kind.old : kind.fresh)) {
      // The one used last is the last to go.
      kept.delete(kind.key);
      kept.set(kind.key, one.c);
      return send(req, res, one.c);
    }
    if (!busy) return make(req, res, kind);
    // Somebody asked for it a moment ago, so it is nearly there.
    return busy.then(() => { const now = copy(); if (now && now.age < kind.old) send(req, res, now.c); else answer(req, res); });
  };
}
