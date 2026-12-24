import { box, codeIn, expect, rows, test } from "./kit";

const STAFF_PAGES = ["/admin", "/admin/checks", "/admin/orders", "/admin/money", "/admin/designs", "/admin/reports", "/admin/people", "/admin/system"];

test("M: staff pages do not exist for anyone else", async ({ open }) => {
  const [{ id: orderPage }] = await rows<{ id: string }>("select id from users where email = 'customer@fettle.test'");
  const out = await open("signed out", { expect404: true });
  for (const path of [...STAFF_PAGES, `/admin/people/${orderPage}`]) {
    await out.goto(path);
    await expect(out.page.getByRole("heading", { name: /No through road|Sign in/ }).filter({ visible: true }).first(), path).toBeVisible();
    await expect(out.page.getByRole("navigation", { name: "Staff tools" })).toHaveCount(0);
  }
  for (const login of ["customer@fettle.test", "maker@fettle.test", "designer@fettle.test"]) {
    const p = await open(login, { expect404: true });
    await p.signIn(login);
    for (const path of [...STAFF_PAGES, `/admin/people/${orderPage}`]) {
      await p.goto(path);
      await expect(p.heading("No through road"), `${login} at ${path}`).toBeVisible();
    }
  }
});

test("M: a listed design is checked by staff, put on the homepage, reported, and taken down", async ({ open }, info) => {
  const title = `Desk peg, ${info.project.name}`, m = await open("creator");
  await m.signIn("customer@fettle.test", "/sell-designs#list");
  await m.page.locator('input[type="file"]').first().setInputFiles(box("desk peg.stl", 24 + Math.random() * 3, 18 + Math.random() * 3, 30 + Math.random() * 3));
  await expect(m.text("desk peg.stl")).toBeVisible();
  await m.field("A picture of it").setInputFiles("public/renders/coat-hook.webp");
  await m.field("Name of the design").fill(title);
  await m.field("One line about it").fill("A peg that screws under a desk");
  await m.field("Category").selectOption("desk");
  await m.page.getByRole("checkbox").filter({ visible: true }).first().check();
  await m.button("Send for checking").click();
  await m.page.waitForURL((u) => u.pathname === "/account/designs");
  await m.sees(title);

  const c = await open("customer");
  await c.goto(`/designs?q=${encodeURIComponent(title)}`);
  await expect(c.page.getByRole("link", { name: title })).toHaveCount(0);

  const s = await open("staff");
  await s.signIn("support@fettle.test", "/admin/designs");
  const row = (p = s) => p.page.getByRole("listitem").filter({ visible: true }).filter({ has: p.page.getByRole("heading", { name: title, exact: true }) });
  await expect(row().getByRole("button", { name: "List it" })).toBeVisible({ timeout: 60_000 });
  await row().getByRole("button", { name: "List it" }).click();
  await expect(row()).toHaveCount(0);

  await c.goto("/designs?in=desk");
  await c.link(title).click();
  await c.sees(title);
  await c.text("Report this design").click();
  await c.field("What is wrong with it?").fill("I drew this one and never put it here.");
  await c.button("Send report").click();
  await expect(c.text(/^Thank you/)).toBeVisible();

  await s.goto("/admin/reports");
  const report = s.page.getByRole("listitem").filter({ visible: true }).filter({ hasText: title }).first();
  await report.getByRole("button", { name: "Take the design down" }).click();
  await report.getByLabel("Why?").fill("The person who drew it says it is theirs.");
  await report.getByRole("button", { name: "Take the design down" }).click();
  await expect(s.page.getByRole("listitem").filter({ visible: true }).filter({ hasText: title }).getByRole("button", { name: "Take the design down" })).toHaveCount(0);
  await expect.poll(async () => { const r = await c.page.request.get(`/designs?in=desk`); return (await r.text()).includes(title); }, { timeout: 30_000 }).toBe(false);
});

test("M: support can read an order but only an administrator can refund it", async ({ open }, info) => {
  const c = await open("customer");
  await c.goto("/designs/control-knob-6mm");
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await c.suburb(/Where is it going/, "Prospect");
  await c.button("Order this print").click();
  await c.field("Full name").fill("Noa Reid");
  await c.field("Email").fill(`noa-${info.project.name}@example.test`);
  await c.field("Street address").fill("6 Test Street");
  await c.button(/^Pay \$/).click();
  await c.pay();
  await c.sees("Waiting for a maker to accept");
  const code = codeIn(c.page.url(), "P");

  const support = await open("support");
  await support.signIn("support@fettle.test", `/admin/orders/${code}`);
  await expect(support.text(code)).toBeVisible();
  await expect(support.page.getByRole("button", { name: "Refund", exact: true })).toHaveCount(0);

  const a = await open("admin");
  await a.signIn("admin@fettle.test", `/admin/orders/${code}`);
  await a.button("Refund", true).click();
  await a.field(/^Why/).fill("Ordered twice by mistake.");
  await a.page.locator("form").filter({ visible: true }).filter({ has: a.page.getByLabel(/^Why/) }).getByRole("button", { name: /refund/i }).first().click();
  await expect.poll(async () => { await c.page.reload(); return c.page.getByRole("heading", { name: /Refunded|Cancelled/ }).filter({ visible: true }).count(); }, { timeout: 60_000 }).toBeGreaterThan(0);
});
