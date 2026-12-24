import { expect, test, wellMade } from "./kit";

/** Every page someone can reach by browsing: no console errors, nothing wider than the screen, no accessibility failures. */
const PUBLIC = ["/", "/designs", "/designs?in=workshop", "/designs?q=nothing+matches+this", "/designs/star-knob-m8", "/upload", "/printers", "/designers", "/designers?for=replacement", "/brief", "/brief/fix", "/bag", "/how-it-works", "/licences", "/prohibited", "/privacy", "/terms", "/sell", "/offer-design", "/sell-designs", "/sign-in", "/sign-up", "/forgot", "/printers/merri-creek-prints", "/designers/noor-haddad"];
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
  await p.sees("No through road");
  await wellMade(p.page, "not found");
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
