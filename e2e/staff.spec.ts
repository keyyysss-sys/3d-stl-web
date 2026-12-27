import { box, cast, codeIn, expect, rows, test, wellMade } from "./kit";

const STAFF_PAGES = ["/admin", "/admin/checks", "/admin/orders", "/admin/money", "/admin/designs", "/admin/reports", "/admin/people", "/admin/system"];

test("M: staff pages do not exist for anyone else", async ({ open }) => {
  const [{ id: orderPage }] = await rows<{ id: string }>("select id from users where email = 'customer@fettle.test'");
  const out = await open("signed out", { expect404: true });
  for (const path of [...STAFF_PAGES, `/admin/people/${orderPage}`]) {
    await out.goto(path);
    await expect(out.page.getByRole("heading", { name: /There is nothing here|Sign in/ }).filter({ visible: true }).first(), path).toBeVisible();
    await expect(out.page.getByRole("navigation", { name: "Staff tools" })).toHaveCount(0);
  }
  for (const login of ["customer@fettle.test", "maker@fettle.test", "designer@fettle.test"]) {
    const p = await open(login, { expect404: true });
    await p.signIn(login);
    for (const path of [...STAFF_PAGES, `/admin/people/${orderPage}`]) {
      await p.goto(path);
      await expect(p.heading("There is nothing here"), `${login} at ${path}`).toBeVisible();
    }
  }
});

test("M: a design is checked by staff, listed, priced, reported, and taken down with everything that hangs off it", async ({ open }, info) => {
  const title = `Desk peg, ${info.project.name}`, m = await open("creator"), { near } = cast(info.project.name);
  await m.signIn("customer@fettle.test", "/sell-designs#list");
  await m.page.locator('input[type="file"]').first().setInputFiles(box("desk peg.stl", 24 + Math.random() * 3, 18 + Math.random() * 3, 30 + Math.random() * 3));
  await expect(m.text("desk peg.stl")).toBeVisible();
  await m.field("A picture of it").setInputFiles("public/renders/coat-hook.webp");
  await m.field("Name of the design").fill(title);
  await m.field("One line about it").fill("A peg that screws under a desk");
  await m.field("Category").selectOption("desk");
  await m.page.locator("label").filter({ hasText: /^Music$/ }).filter({ visible: true }).click();
  await m.page.getByRole("checkbox", { name: /^I made this/ }).check();
  await m.button("Send for checking").click();
  await m.page.waitForURL((u) => u.pathname === "/account/designs");
  await m.sees(title);
  // Until it is listed, only the person who sent it can see its picture.
  const own = m.page.getByRole("listitem").filter({ visible: true }).filter({ hasText: title }).locator("img");
  await expect.poll(() => own.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  const file = (await own.getAttribute("src"))!, small = `/_next/image?url=${encodeURIComponent(file)}&w=640&q=75`;

  const c = await open("customer", { expect404: true });
  await c.goto(`/designs?q=${encodeURIComponent(title)}`);
  await expect(c.page.getByRole("link", { name: title })).toHaveCount(0);
  expect([await m.isSent(file), await c.isSent(file), await c.isSent(small)]).toEqual([200, 404, 404]);

  const s = await open("staff");
  await s.signIn("support@fettle.test", "/admin/designs");
  const row = (p = s) => p.page.getByRole("listitem").filter({ visible: true }).filter({ has: p.page.getByRole("heading", { name: title, exact: true }) });
  await expect(row().getByRole("button", { name: "List it" })).toBeVisible({ timeout: 60_000 });
  await row().getByRole("button", { name: "List it" }).click();
  await expect(row()).toHaveCount(0);

  await c.goto("/designs?in=desk");
  await c.link(title).click();
  await c.sees(title);
  expect([await c.isSent(file), await c.isSent(small)]).toEqual([200, 200]);
  // Its creator said who it is for, so it is on that hobby's page as well.
  await c.goto("/into/music");
  await c.link(title).click();
  await c.page.waitForURL(/\/designs\/[^?]/);

  // Somebody gets a price and keeps it for later. Its creator does not share the 3D file, so the page shows the picture.
  const listing = c.page.url();
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await c.suburb(/Where is it going/, near.suburb);
  await expect(c.button("Order this print")).toBeEnabled({ timeout: 90_000 });
  await expect(c.text(/do not share the 3D file/)).toBeVisible();
  await expect.poll(() => c.page.getByRole("img", { name: title }).filter({ visible: true }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  const price = c.page.url();
  await c.button(/^Add to bag/).click();
  await expect(c.text("In your bag.")).toBeVisible();

  await c.goto(listing);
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
  for (const page of ["/designs?in=desk", "/into/music"]) await expect.poll(async () => (await (await c.page.request.get(page)).text()).includes(title), { message: page, timeout: 30_000 }).toBe(false);

  // Its pictures go with it, also from the resizer's own copies, and the price in the bag no longer buys anything.
  expect([await c.isSent(file), await c.isSent(small), await m.isSent(file)]).toEqual([404, 404, 200]);
  await c.goto("/bag");
  await expect(c.text("This design is no longer listed, so it cannot be ordered.")).toBeVisible();
  await expect(c.button(/^Pay/)).toHaveCount(0);
  await wellMade(c.page, "a bag with a design that is gone");
  await c.goto(price);
  await c.sees("No longer listed");
  await expect(c.button("Order this print")).toHaveCount(0);
  await wellMade(c.page, "the price of a design that is gone");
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
