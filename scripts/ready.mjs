import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

/**
 * Hands out again what was just made for somebody else, where everybody gets the same. It stands in front of Next, which would do all the
 * work again: about 2 ms for each script and picture, and 15 to 25 ms for a page. A visit asks for dozens of files and a few pages.
 */
const FILES = /^\/(?:_next\/static|img|renders)\/[^?]+$|^\/_next\/image\?url=%2Frenders%2F[\w%.-]+&w=\d+&q=\d+(?:&dpl=[\w-]+)?$/;
/** Pages that look the same to everybody who has nothing of their own here. */
const PAGES = /^\/(?:(?:designs|printers|designers)(?:\/[\w-]+)?|into\/[\w-]+|how-it-works|sell|offer-design|sell-designs|licences|prohibited|terms|privacy|refunds|cookies|contact|upload)?(?:\?|$)/;
/**
 * Next sends browsers a page whose title and picture come late, and programs that make link previews one with both at the top. A CDN cannot
 * tell the two apart, so everybody gets the second. It takes a little longer to make, but it is made for many.
 */
const PREVIEW = "facebookexternalhit/1.1", BROWSER = "Mozilla/5.0";
/** What Next looks at to decide which part of a page to send, and what decides the page's security headers. */
const PART = ["next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url"], DIFFERS = ["host", "x-forwarded-host", "x-forwarded-proto", "sec-fetch-dest", "rsc", ...PART];
/** What advertisers and social networks add to a link so that each click has an address of its own. No page here reads them. */
const TAGS = /^(?:utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|ttclid|twclid|igshid|igsh|li_fat_id|mc_cid|mc_eid|_ga|_gl|yclid|epik|srsltid)$/;
/** What belongs to one connection or one moment. */
const NOT_KEPT = ["connection", "keep-alive", "transfer-encoding", "date", "content-length"];

const HOUR = 3600_000, ONE = 1024 * 1024, ALL = 96 * ONE;
/** How long a page is good for, and how long the old one may still go out while a new one is made. */
const FRESH = 20_000, OLD = 60_000;
/**
 * For a CDN: keep it for 20 seconds, and for five minutes more if the site does not answer. A browser asks every time, because its owner may have
 * signed in since. It says nothing of using an old copy meanwhile, which browsers would do as well. The second line says the same to CDNs alone:
 * at Cloudflare `s-maxage` cancels `stale-if-error`, and CloudFront reads only the first.
 */
const SHARED = { "cache-control": "public, max-age=0, s-maxage=20, stale-if-error=300", "cdn-cache-control": "max-age=20, stale-if-error=300" };

/**
 * How many pages one copy draws at a time, and how many more may wait. Drawing takes a processor, so drawing all of them at once only makes all
 * of them late. With 750 at once, not one was finished after 15 seconds, and pages that were ready could not go out either. Four get the most done.
 */
const AT_ONCE = 4, LINE = 200;
/** A page that waits for somebody else, say for a slow phone to take it, costs no processor. After this long the next one may start. */
const PATIENCE = 500;
/** What has to be drawn. Everything else, payments and uploads among it, goes straight on. */
const DRAWN = /^\/(?!(?:api|_next|img|renders)\/)[^.?]*(?:\?|$)/;

/** For somebody who comes when the line is too long. It tries again by itself, not everybody at the same moment. */
function busy(req, res) {
  const wait = 10 + Math.floor(Math.random() * 15);
  res.writeHead(503, {
    "retry-after": wait, "cache-control": "no-store", "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  });
  res.end(req.method === "HEAD" ? undefined : `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="${wait}"><title>Busy right now</title>
<style>body{margin:0;min-height:100vh;background:#0f5c47 repeating-linear-gradient(90deg,transparent 0 23px,rgb(223 233 168/.2) 23px 24px);color:#000;font:1.125rem/1.5 Arial,sans-serif}main{box-sizing:border-box;width:calc(100% - 2rem);max-width:40rem;margin:12vh auto;padding:2.5rem 2rem;background:#fff;border-radius:4px}h1{margin:0;font-size:2.25rem;line-height:1.1}a{display:inline-block;padding:.875rem 1.5rem;border:2px solid #000;border-radius:8px;background:#ffc800;color:#000;font-weight:700;text-decoration:none}a:focus-visible{outline:3px solid #000;outline-offset:3px}</style></head>
<body><main><h1>More people are here than we can serve at once</h1><p>Your bag, your files and anything you paid for are safe. This page tries again by itself in about ${wait} seconds.</p><a href="">Try again now</a></main></body></html>`);
}

/** Somebody who has only looked around has no cookies of ours. `src/proxy.ts` gives them out when people do something, and from then on their pages are their own. */
const looking = (req) => !/fettle/.test(req.headers.cookie ?? "");

/**
 * Whether a CDN may hand this answer to others. It goes by the address alone, so nothing else in the request may have shaped the page, or one odd
 * request could put its page in front of everybody. Next itself checks that the address of a part of a page matches the headers in `PART`.
 */
function ordinary({ url, headers: h }) {
  const site = URL.parse(process.env.APP_URL ?? ""), part = /[?&]_rsc\b/.test(url);
  return (!h["x-forwarded-host"] || h["x-forwarded-host"] === site?.host) && (!h["x-forwarded-proto"] || `${h["x-forwarded-proto"]}:` === site?.protocol) && (part ? h.rsc === "1" : !h.rsc && PART.every((k) => !h[k]));
}

/** The address without what an advertiser added to it. */
function plain(url) {
  const at = url.indexOf("?");
  if (at < 0) return url;
  const asked = url.slice(at + 1).split("&"), left = asked.filter((x) => !TAGS.test(x.split("=")[0]));
  return left.length === asked.length ? url : url.slice(0, at) + (left.length ? `?${left.join("&")}` : "");
}

function legible(url) {
  try { return !!decodeURIComponent(url.split("?")[0]); } catch { return false; }
}

function kindOf(req) {
  if (req.method !== "GET" || req.headers.range) return null;
  const zip = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  if (FILES.test(req.url)) {
    // The same picture goes out in another format to a browser that takes it.
    const formats = req.url.startsWith("/_next/image") && ["avif", "webp"].filter((f) => (req.headers.accept ?? "").includes(`image/${f}`));
    return { key: `${req.url} ${zip} ${formats}`, page: false, fresh: HOUR, old: HOUR };
  }
  if (!looking(req) || !zip || !PAGES.test(req.url) || ![undefined, "document", "empty"].includes(req.headers["sec-fetch-dest"])) return null;
  const url = plain(req.url), key = JSON.stringify([url, ...DIFFERS.map((h) => req.headers[h] ?? 0)]);
  return key.length < 8000 ? { key, url, page: true, fresh: FRESH, old: OLD } : null;
}

/** Whether something went wrong in one part of a page while the rest of it was sent. The next person should not get that. */
const broken = (body) => /\$RX\("|(?:^|\n)[\da-f]+:E\{"digest"/.test(gunzipSync(body).toString());

/**
 * Wraps Next, or whatever answers requests. `changedAt` says when a design, a maker or a designer last changed.
 * @param {import("node:http").RequestListener} answer
 * @param {{ now?: () => number; most?: number; changedAt?: () => number; atOnce?: number; line?: number }} [options]
 */
export function ready(next, { now = Date.now, most = ALL, changedAt = () => 0, atOnce = AT_ONCE, line = LINE } = {}) {
  /** Those who wait. First whoever does something, say pays, and pages that many will get. Then everybody else, in the order they came. */
  const first = [], others = [];
  let drawing = 0;

  /** Lets Next answer, when it is this one's turn. `many` says that a copy of it goes to others as well. */
  function answer(req, res, many = false) {
    if (!DRAWN.test(req.url)) return next(req, res);
    const ahead = many || !["GET", "HEAD"].includes(req.method), long = first.length + others.length;
    // A page that is open asks for parts of itself. If we said no, the browser would load it all again, and what somebody typed would be gone.
    if (long >= line * (ahead ? 10 : req.headers.rsc ? 3 : 1)) return busy(req, res);
    if (drawing < atOnce) return draw(req, res);
    (ahead ? first : others).push([req, res]);
  }
  function draw(req, res) {
    // Next adds nearly as many of these as Node allows before it warns of a leak.
    res.setMaxListeners(20);
    let mine = true;
    const over = () => {
      if (!mine) return;
      mine = false;
      clearTimeout(slow);
      drawing--;
      for (let who; drawing < atOnce && (who = first.shift() ?? others.shift());) if (!who[1].destroyed && !who[1].closed) draw(...who);
    }, slow = setTimeout(over, PATIENCE);
    drawing++;
    res.once("finish", over).once("close", over);
    return next(req, res);
  }

  /** @type {Map<string, { at: number; headers: Record<string, any>; body: Buffer }>} */
  const kept = new Map();
  /** @type {Map<string, Promise<void>>} */
  const making = new Map();
  let bytes = 0;
  const weight = (key) => key.length + (kept.get(key)?.body.length ?? 0);
  const drop = (key) => { if (kept.has(key)) bytes -= weight(key); kept.delete(key); };

  function send(req, res, { headers, body }, page) {
    const same = headers.etag && (req.headers["if-none-match"] ?? "").split(/,\s*/).includes(headers.etag);
    // Only a copy that was seen whole and sound is offered to a CDN, so the first one of each goes out as private.
    res.writeHead(same ? 304 : 200, { ...headers, ...(page && ordinary(req) && SHARED), ...(!same && { "content-length": body.length }) });
    res.end(same ? undefined : body);
  }

  /** Lets Next answer, and keeps a copy of what it said. */
  function make(req, res, { key, url, page }) {
    // Many will get this page, so it is made without the cookies of whoever came first, even those of others.
    if (page) { req.url = url; delete req.headers.cookie; req.headers["user-agent"] = req.headers.rsc ? BROWSER : PREVIEW; }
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
      const headers = Object.fromEntries(Object.entries(res.getHeaders()).filter(([k]) => !NOT_KEPT.includes(k))), body = Buffer.concat(parts);
      // Something with a cookie in it was meant for one person.
      const good = !headers["set-cookie"] && (page ? headers["content-encoding"] === "gzip" : /\bpublic\b/.test(String(headers["cache-control"])));
      if (page) Object.assign(headers, { etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`, vary: [headers.vary ?? [], "Cookie"].flat().join(", ") });
      if (res.statusCode === 200 && size <= ONE && good && !(page && broken(body))) {
        drop(key);
        kept.set(key, { at, headers, body });
        bytes += weight(key);
        while (bytes > most) drop(kept.keys().next().value);
      }
      done();
    }).once("close", done));
    making.set(key, over.then(() => { if (making.get(key) === mine) making.delete(key); }));
    const mine = making.get(key);
    return answer(req, res, true);
  }

  return (req, res) => {
    // Next would answer with an error of its own and log one each time.
    if (!legible(req.url)) return res.writeHead(400, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }).end("This web address is not complete.");
    const kind = kindOf(req);
    if (!kind) return answer(req, res);
    const copy = () => { const c = kept.get(kind.key); return c && (!kind.page || c.at > changedAt()) ? { c, age: now() - c.at } : null; }, one = copy(), busy = making.get(kind.key);
    if (one && one.age < (busy ? kind.old : kind.fresh)) {
      // The one used last is the last to go.
      kept.delete(kind.key);
      kept.set(kind.key, one.c);
      return send(req, res, one.c, kind.page);
    }
    if (!busy) return make(req, res, kind);
    // Somebody asked for it a moment ago, so it is nearly there.
    return busy.then(() => { const now = copy(); if (now && now.age < kind.old) send(req, res, now.c, kind.page); else answer(req, res); });
  };
}
