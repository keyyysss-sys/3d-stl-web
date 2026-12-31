import { spawn } from "node:child_process";
import { existsSync, openSync, statSync } from "node:fs";
import { createServer, request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page, Route } from "@playwright/test";
import { cast, expect, rows, test, wellMade } from "./kit";
import { PORT, RUN_ENV } from "./settings";

/** Every page someone can reach by browsing: no console errors, nothing wider than the screen, no accessibility failures. */
const PUBLIC = ["/", "/designs", "/designs?in=workshop", "/designs?q=nothing+matches+this", "/designs/star-knob-m8", "/designs/plant-labels", "/upload", "/designs?into=space", "/into/bikes", "/into/space", "/printers", "/printers?into=bikes", "/designers", "/designers?for=replacement", "/designers?into=bikes", "/brief", "/brief/fix", "/bag", "/how-it-works", "/licences", "/prohibited", "/refunds", "/privacy", "/terms", "/cookies", "/contact", "/sell", "/offer-design", "/sell-designs", "/sign-in", "/sign-up", "/forgot", "/verify/school?token=nothing", "/verify/new-email?token=nothing", "/printers/dana", "/designers/noor-haddad"];
const AREAS: [string, string, string[]][] = [
  ["a customer", "customer@fettle.test", ["/account", "/account/messages", "/account/saved", "/account/designs", "/account/settings", "/sell-designs"]],
  ["a maker", "maker3@fettle.test", ["/maker", "/maker/quotes", "/maker/printers", "/maker/printers?add=1", "/maker/settings", "/maker/payouts"]],
  ["a designer", "designer4@fettle.test", ["/designer", "/designer/profile", "/designer/payouts"]],
  ["staff", "admin@fettle.test", ["/admin", "/admin/checks", "/admin/orders", "/admin/money", "/admin/designs", "/admin/reports", "/admin/people", "/admin/system"]],
];

for (const half of [0, 1]) test(`public pages are well made (${half + 1} of 2)`, { tag: "@phone" }, async ({ open }) => {
  const p = await open("visitor");
  // Nothing of anybody else's is in our pages, so nobody else hears who looks at them.
  const asked = new Set<string>();
  p.page.on("request", (r) => void (/^http/.test(r.url()) && asked.add(new URL(r.url()).origin)));
  for (const path of PUBLIC.filter((_, i) => i % 2 === half)) {
    const r = await p.goto(path);
    expect(r!.status(), path).toBe(200);
    await expect(p.page.getByRole("heading", { level: 1 }).filter({ visible: true }).first(), path).toBeVisible();
    await wellMade(p.page, path);
  }
  expect([...asked]).toEqual([new URL(p.page.url()).origin]);
});

for (const [who, login, paths] of AREAS) test(`${who}'s pages are well made`, { tag: "@phone" }, async ({ open }) => {
  const p = await open(who);
  await p.signIn(login);
  for (const path of paths) {
    const r = await p.goto(path);
    expect(r!.status(), path).toBe(200);
    await expect(p.page.getByRole("heading", { level: 1 }).filter({ visible: true }).or(p.page.getByRole("heading", { level: 1 })).first(), path).toBeAttached();
    await wellMade(p.page, path);
  }
});

test("an address that goes nowhere says so", async ({ open }) => {
  const p = await open("visitor", { expect404: true });
  const r = await p.goto("/no/such/page");
  expect(r!.status()).toBe(404);
  await p.sees("There is nothing here");
  await wellMade(p.page, "not found");
});

test("an address with odd numbers or characters in it still opens a page", async ({ open }) => {
  const p = await open("visitor");
  for (const path of ["/designs?page=1e300", "/designs?page=1.3", "/designs?page=Infinity", "/designers?show=60.5", "/printers?show=30.5"]) {
    await p.goto(path);
    await expect(p.page.getByRole("heading", { level: 1 }).filter({ visible: true }).first(), path).toBeVisible();
    await expect(p.page.getByText("Something broke on our side"), path).toHaveCount(0);
  }
  // The same words as for any code we do not know.
  for (const code of ["P-NOBODY1", "a%00b"]) for (const [path, says] of [[`/orders/${code}`, "We cannot open that order here"], [`/requests/${code}`, "We cannot open that brief here"], [`/o/${code}/key`, "We cannot open that order here"]]) {
    await p.goto(path);
    await p.sees(says);
  }
});

test("a suburb box asks once somebody stops typing, and Enter does not wait for the list", async ({ open }) => {
  const p = await open("visitor"), box = p.page.getByRole("combobox", { name: /suburb/i }).filter({ visible: true }).first(), asked: string[] = [];
  p.page.on("request", (r) => { if (r.url().includes("/api/localities?q=")) asked.push(new URL(r.url()).searchParams.get("q")!); });
  await p.goto("/printers");
  await box.click();
  await box.pressSequentially("brunswick", { delay: 100 });
  await expect(p.page.getByRole("option").filter({ visible: true }).first()).toContainText("Brunswick");
  expect(asked).toEqual(["brunswick"]);
  // The list still answers "brunswick" at this point.
  await box.pressSequentially(" east");
  await box.press("Enter");
  await p.sees("Who prints near Brunswick East?");
});

test("the main menu works on a small screen and by keyboard", { tag: "@phone" }, async ({ open }, info) => {
  const p = await open("visitor");
  await p.goto("/");
  await p.page.keyboard.press("Tab");
  await expect(p.page.locator(":focus")).toHaveText(/Skip/);
  if (info.project.name !== "phone") return;
  await p.button("Menu").click();
  await wellMade(p.page, "open menu");
  await p.page.getByRole("dialog").getByRole("link", { name: "Find a designer" }).click();
  await p.page.waitForURL(/\/designers/);
  await expect(p.page.getByRole("dialog")).toBeHidden();
});

test("somebody who only looks around gets no cookie anywhere, and what a CDN may keep is never somebody's own", async ({ playwright, baseURL }) => {
  // The router asks for the same pages in several ways. Each is asked for twice, because only the second one is offered to a CDN.
  const ask = async (path: string, headers: Record<string, string>) => {
    const r = await playwright.request.newContext({ baseURL }), got = await r.get(path, { headers, maxRedirects: 0 }), h = got.headers();
    const said = { to: h.location, keep: h["cache-control"] ?? "", cookie: h["set-cookie"] ?? "", vary: h.vary ?? "" };
    await r.dispose();
    return said;
  };
  const picture = (await rows<{ id: string }>("select image_file_id as id from designs where status = 'published' and image_file_id is not null limit 1"))[0]?.id;
  const ways: Record<string, string>[] = [{}, { rsc: "1" }, { rsc: "1", "next-router-prefetch": "1" }, { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_tree" }];
  const paths = [...PUBLIC, "/sign-in", "/sign-up", "/no/such/page", "/robots.txt", "/sitemap.xml", ...(picture ? [`/api/files/${picture}`, `/_next/image?url=${encodeURIComponent(`/api/files/${picture}`)}&w=640&q=75`] : [])];
  const at: Record<string, string>[] = [{}, { cookie: "fettle_visitor=0b6cfb0e-6a5c-4f0e-9c60-7d7c0a3f1f11" }];
  let shared = 0;
  for (const headers of ways) await Promise.all(paths.map(async (path) => {
    for (const who of at) if (!who.cookie || !headers["next-router-prefetch"]) for (let time = 0, a = await ask(path, { ...headers, ...who }), hops = 0; time < 2; time++, a = await ask(path, { ...headers, ...who })) {
      const say = `${path} asked with ${JSON.stringify({ ...headers, ...who })}`;
      for (; a.to && hops < 3; hops++) { expect.soft(a.cookie, say).toBe(""); a = await ask(a.to, { ...headers, ...who }); }
      expect.soft(a.cookie, say).toBe("");
      if (!a.keep.includes("s-maxage=20")) continue;
      shared++;
      expect.soft(who, say).toEqual({});
      expect.soft(a.vary, say).toMatch(/cookie/i);
    }
  }));
  expect(shared).toBeGreaterThan(PUBLIC.length);
});

test("a link that was shared opens as it should, leaves nothing on the device, and the visit is counted once", async ({ open }) => {
  const p = await open("visitor"), steps = async () => (await rows<{ n: number }>("select count(*)::int as n from funnel_events where event = 'landing'"))[0].n, before = await steps();
  await p.goto("/?utm_source=a&fbclid=b");
  await p.sees("Someone near you can print that.");
  // The title and the picture for link previews are at the top, for whoever asks: a CDN hands the same page to everybody.
  expect(await p.page.evaluate(() => [document.head.querySelectorAll("title").length, !!document.head.querySelector('meta[property="og:image"]')])).toEqual([1, true]);
  await p.page.getByRole("link", { name: "How it works" }).first().click();
  await p.page.waitForURL(/how-it-works/);
  await p.page.goBack();
  await p.sees("Someone near you can print that.");
  expect(await p.page.evaluate(async () => [document.cookie, localStorage.length, sessionStorage.length, (await indexedDB.databases()).length])).toEqual(["", 0, 0, 0]);
  expect(await p.page.context().cookies()).toEqual([]);
  await p.page.close({ runBeforeUnload: true });
  await expect.poll(steps, { timeout: 10_000 }).toBeGreaterThan(before);
});

/** Pages with something to wait for, and the file that holds the part of each that is made at build time. */
const FRAMES: Record<string, string> = { "/": "index", "/designs": "designs", "/designs/star-knob-m8": "designs/[slug]", "/printers": "printers", "/printers/dana": "printers/[slug]", "/designers": "designers", "/designers/noor-haddad": "designers/[slug]", "/into/bikes": "into/[hobby]", "/bag": "bag" };

test("nothing jumps while a page loads, and its biggest picture does not wait", { tag: "@phone" }, async ({ browser, baseURL }, info) => {
  // Stands between the browser and the site, and hands over the frame of a page a second before the rest, as a slow database would.
  const late = createServer((q, s) => void q.pipe(request(baseURL + q.url!, { method: q.method, headers: { ...q.headers, "accept-encoding": "identity" } }, async (a: IncomingMessage) => {
    s.writeHead(a.statusCode!, a.headers);
    const frame = q.headers.accept?.includes("text/html") ? FRAMES[q.url!] : undefined, all = Buffer.concat(await a.toArray());
    const at = frame ? statSync(`.next/standalone/.next/server/app/${frame}.html`).size : 0;
    if (frame) { s.write(all.subarray(0, at)); await new Promise((r) => setTimeout(r, 1000)); }
    s.end(all.subarray(at));
  })));
  await new Promise<void>((r) => late.listen(0, "127.0.0.1", r));
  const context = await browser.newContext(info.project.use), width = info.project.use.viewport!.width;
  await context.addInitScript(() => {
    const seen = Object.assign(window, { moved: 0, who: [] as string[], lazy: "" });
    new PerformanceObserver((l) => (l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources: { node?: Element }[] })[]).forEach((e) => { if (!e.hadRecentInput) { seen.moved += e.value; seen.who.push(...e.sources.map((x) => x.node?.nodeName ?? "")); } })).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { const e = (l.getEntries() as (PerformanceEntry & { element?: HTMLImageElement })[]).at(-1)!.element; seen.lazy = e?.loading === "lazy" ? e.currentSrc : ""; }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  try {
    for (const path of Object.keys(FRAMES)) {
      const page = await context.newPage(), blocks = page.locator(".hold").filter({ visible: true });
      await page.goto(`http://127.0.0.1:${(late.address() as AddressInfo).port}${path}`, { waitUntil: "commit" });
      await expect(blocks.first(), path).toBeVisible();
      expect.soft(await page.evaluate((w) => [...document.querySelectorAll(".hold")].filter((e) => !e.closest(".overflow-hidden") && e.getBoundingClientRect().right > w + 1).length, width), `${path}: grey blocks past the edge of the screen`).toBe(0);
      await expect(blocks).toHaveCount(0);
      await expect(page.getByRole("contentinfo")).toBeVisible();
      await page.waitForLoadState("load");
      await page.waitForTimeout(500);
      const { moved, who, lazy } = await page.evaluate(() => { const { moved, who, lazy } = window as unknown as { moved: number; who: string[]; lazy: string }; return { moved, who, lazy }; });
      expect.soft(moved, `${path} moved: ${who}`).toBeLessThan(0.1);
      expect.soft(lazy, `${path}: its biggest picture is lazy`).toBe("");
      await page.close();
    }
  } finally {
    await context.close();
    late.closeAllConnections();
    late.close();
  }
});

/** From now on nothing this person sends arrives, until the function it gives back is called. */
async function cutOff(page: Page) {
  const drop = (r: Route) => (r.request().method() === "POST" ? r.abort("connectionreset") : r.continue());
  await page.route("**/*", drop);
  return () => page.unroute("**/*", drop);
}
const LOST = "We lost the connection to the site";

test("when the connection drops nobody loses what they typed, and sending it again works", async ({ open }) => {
  const c = await open("customer", { expectDrops: true }), words = "A bracket that holds a cordless drill by its handle on a garage wall.";
  await c.goto("/brief");
  await c.field("What do you need?").fill("Drill bracket");
  await c.field("Tell a designer about it").fill(words);
  await c.field("Your first name").fill("Mika Lund");
  let back = await cutOff(c.page);
  await c.button("Choose who to ask").click();
  await expect(c.text(LOST)).toBeInViewport();
  await expect(c.field("Tell a designer about it")).toHaveValue(words);
  await wellMade(c.page, "a brief that did not arrive");
  await back();
  await c.button("Choose who to ask").click();
  await c.page.waitForURL(/\/requests\/R-/);

  // Saving shows at once, and goes back when it did not arrive.
  await c.goto("/designers/noor-haddad");
  back = await cutOff(c.page);
  await c.button("Save for later").click();
  await expect(c.text(LOST)).toBeInViewport();
  await expect(c.button("Save for later")).toBeEnabled();
  await back();
  await c.button("Save for later").click();
  await expect(c.button("Saved. Remove it")).toBeVisible();
});

test("when the connection drops the bag stays usable", async ({ open }, info) => {
  const c = await open("customer", { expectDrops: true });
  await c.goto("/designs/star-knob-m8");
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await c.suburb(/Where is it going/, cast(info.project.name).near.suburb);
  await expect(c.button("Add to bag and keep looking")).toBeEnabled();
  let back = await cutOff(c.page);
  await c.button("Add to bag and keep looking").click();
  await expect(c.text(LOST)).toBeVisible();
  await expect(c.button("Add to bag and keep looking")).toBeEnabled();
  await back();
  await c.button("Add to bag and keep looking").click();
  await c.link("Open your bag").click();
  await c.sees("Your bag");

  back = await cutOff(c.page);
  await c.field("Quantity").selectOption("2");
  await expect(c.text(LOST)).toBeInViewport();
  await expect(c.field("Quantity")).toHaveValue("1");
  await c.button(/^Remove/).click();
  await expect(c.text(LOST)).toBeInViewport();
  await expect(c.button(/^Remove/)).toBeEnabled();
  await wellMade(c.page, "a bag that did not hear back");
  await back();
  await c.field("Quantity").selectOption("2");
  await expect(c.text(LOST)).toBeHidden();
  await expect(c.field("Quantity")).toHaveValue("2");
  await c.button(/^Remove/).click();
  await c.sees("Nothing in it yet");
});

test("a new page fades in, and only then, and never for people who want less movement", async ({ browser }, info) => {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    const context = await browser.newContext({ ...info.project.use, reducedMotion }), page = await context.newPage(), moves = reducedMotion === "reduce" ? 0 : 1;
    await context.addInitScript(() => {
      const w = Object.assign(window, { fades: [] as number[] }), animate = Element.prototype.animate;
      Element.prototype.animate = function (...how) { if (this.id === "main") w.fades.push((how[1] as KeyframeAnimationOptions).duration as number); return animate.apply(this, how); };
    });
    const fades = () => page.evaluate(() => (window as unknown as { fades: number[] }).fades), h1 = page.getByRole("heading", { level: 1 }).filter({ visible: true });
    await page.goto("/terms");
    await expect(h1).toContainText("Terms");
    expect(await fades(), "the first visit").toEqual([]);
    await page.getByRole("contentinfo").getByRole("link", { name: "How it works" }).click();
    await expect(h1).not.toContainText("Terms");
    expect(await fades()).toHaveLength(moves);
    for (const ms of await fades()) expect(ms).toBeLessThanOrEqual(200);
    await page.goBack();
    await expect(h1).toContainText("Terms");
    expect(await fades(), "going back").toHaveLength(moves);
    await context.close();
  }
});

test("without its database, and with nowhere to write its log, the site keeps its menu and every page that can do without", async ({ browser }) => {
  // Linux has a file that is always full. Elsewhere the log is thrown away.
  const port = PORT + 2, at = `http://localhost:${port}`, nowhere = existsSync("/dev/full") ? openSync("/dev/full", "w") : "ignore";
  const site = spawn("node", [".next/standalone/serve.mjs"], { env: { ...process.env, ...RUN_ENV, WEB_COPIES: "1", DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", APP_URL: at, PORT: String(port), HOSTNAME: "localhost" } as NodeJS.ProcessEnv, stdio: ["ignore", nowhere, nowhere] });
  try {
    await expect.poll(() => fetch(`${at}/api/health`).then((r) => r.status, () => 0)).toBe(503);
    expect(await Promise.all([at, `http://localhost:${PORT}`].map((site) => fetch(`${site}/api/health/worker`).then((r) => r.status)))).toEqual([503, 200]);
    const page = await browser.newPage(), h1 = page.getByRole("heading", { level: 1 }).filter({ visible: true });
    const menu = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Find a printer" });
    for (const [path, title] of [["/terms", "Terms"], ["/privacy", "What we know about you"], ["/prohibited", "What we will not print"], ["/sign-in", "Sign in"]]) {
      await page.goto(at + path);
      await expect(page.getByRole("link", { name: "Bag" })).toBeVisible();
      await expect(h1, path).toContainText(title);
      await expect(menu).toBeVisible();
    }
    await page.goto(`${at}/printers`);
    await expect(h1).toHaveText("Something broke on our side");
    await expect(menu).toBeVisible();
    await page.close();
  } finally {
    site.kill();
  }
});
