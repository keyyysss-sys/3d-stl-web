import { spawn } from "node:child_process";
import { expect, rows, test, wellMade } from "./kit";
import { PORT, RUN_ENV } from "./settings";

/** Every page someone can reach by browsing: no console errors, nothing wider than the screen, no accessibility failures. */
const PUBLIC = ["/", "/designs", "/designs?in=workshop", "/designs?q=nothing+matches+this", "/designs/star-knob-m8", "/upload", "/designs?into=space", "/into/bikes", "/into/space", "/printers", "/printers?into=bikes", "/designers", "/designers?for=replacement", "/designers?into=bikes", "/brief", "/brief/fix", "/bag", "/how-it-works", "/licences", "/prohibited", "/privacy", "/terms", "/sell", "/offer-design", "/sell-designs", "/sign-in", "/sign-up", "/forgot", "/verify/school?token=nothing", "/verify/new-email?token=nothing", "/printers/dana", "/designers/noor-haddad"];
const AREAS: [string, string, string[]][] = [
  ["a customer", "customer@fettle.test", ["/account", "/account/messages", "/account/saved", "/account/designs", "/account/settings", "/sell-designs"]],
  ["a maker", "maker3@fettle.test", ["/maker", "/maker/quotes", "/maker/printers", "/maker/printers?add=1", "/maker/settings", "/maker/payouts"]],
  ["a designer", "designer4@fettle.test", ["/designer", "/designer/profile", "/designer/payouts"]],
  ["staff", "admin@fettle.test", ["/admin", "/admin/checks", "/admin/orders", "/admin/money", "/admin/designs", "/admin/reports", "/admin/people", "/admin/system"]],
];

for (const half of [0, 1]) test(`public pages are well made (${half + 1} of 2)`, async ({ open }) => {
  const p = await open("visitor");
  for (const path of PUBLIC.filter((_, i) => i % 2 === half)) {
    const r = await p.goto(path);
    expect(r!.status(), path).toBe(200);
    await expect(p.page.getByRole("heading", { level: 1 }).filter({ visible: true }).first(), path).toBeVisible();
    await expect(p.page.locator(".hold").filter({ visible: true })).toHaveCount(0);
    await wellMade(p.page, path);
  }
});

for (const [who, login, paths] of AREAS) test(`${who}'s pages are well made`, async ({ open }) => {
  const p = await open(who);
  await p.signIn(login);
  for (const path of paths) {
    const r = await p.goto(path);
    expect(r!.status(), path).toBe(200);
    await expect(p.page.getByRole("heading", { level: 1 }).filter({ visible: true }).or(p.page.getByRole("heading", { level: 1 })).first(), path).toBeAttached();
    await expect(p.page.locator(".hold").filter({ visible: true })).toHaveCount(0);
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

test("the main menu works on a small screen and by keyboard", async ({ open }, info) => {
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

test("an answer that hands out a visitor id is never one a CDN may keep", async ({ playwright, baseURL }, info) => {
  test.skip(info.project.name === "phone", "The headers are the same on every screen");
  // Nobody here has been before, so every page wants to give them an id. The router asks for the same pages in several ways.
  const first = async (path: string, headers: Record<string, string>) => {
    const r = await playwright.request.newContext({ baseURL }), got = await r.get(path, { headers, maxRedirects: 0 }), h = got.headers();
    const said = { status: got.status(), to: h.location, keep: h["cache-control"] ?? "", id: (h["set-cookie"] ?? "").includes("fettle_visitor") };
    await r.dispose();
    return said;
  };
  const picture = (await rows<{ id: string }>("select image_file_id as id from designs where status = 'published' and image_file_id is not null limit 1"))[0]?.id;
  const ways: Record<string, string>[] = [{}, { rsc: "1" }, { rsc: "1", "next-router-prefetch": "1" }, { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_tree" }];
  const paths = [...PUBLIC, "/sign-in", "/sign-up", "/no/such/page", "/robots.txt", "/sitemap.xml", ...(picture ? [`/api/files/${picture}`, `/_next/image?url=${encodeURIComponent(`/api/files/${picture}`)}&w=640&q=75`] : [])];
  let ids = 0;
  for (const headers of ways) await Promise.all(paths.map(async (path) => {
    let a = await first(path, headers);
    for (let hops = 0; a.to && hops < 3; hops++) {
      if (a.id) expect.soft(a.keep, `${path} sends on ${JSON.stringify(headers)}`).toMatch(/no-store/);
      a = await first(a.to, headers);
    }
    if (a.id) ids++;
    if (a.id) expect.soft(a.keep, `${path} asked with ${JSON.stringify(headers)}`).toMatch(/no-store/);
  }));
  expect(ids).toBeGreaterThan(PUBLIC.length);
});

test("without its database the site keeps its menu, and every page that can do without", async ({ browser }, info) => {
  test.skip(info.project.name === "phone", "This tries the server, not the screen");
  const port = PORT + 2, at = `http://localhost:${port}`;
  const site = spawn("node", [".next/standalone/server.js"], { env: { ...process.env, ...RUN_ENV, DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", APP_URL: at, PORT: String(port), HOSTNAME: "localhost" } as NodeJS.ProcessEnv, stdio: "ignore" });
  try {
    await expect.poll(() => fetch(`${at}/api/health`).then((r) => r.status, () => 0)).toBe(503);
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
