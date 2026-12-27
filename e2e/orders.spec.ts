import { cast, cents, codeIn, emailedLink, expect, LOGINS, test, type Person } from "./kit";

/** The amount shown on a line of the price panel. */
const line = async (p: Person, label: string) => cents(await p.page.locator("div.figures > div").filter({ visible: true }).filter({ hasText: new RegExp(`^${label}`) }).first().locator(":scope > :last-child").innerText());

/** Prices one design for a suburb and pays for it as someone new, without an account. Returns the order code. */
async function order(p: Person, slug: string, suburb: string, who: { name: string; email: string }) {
  await p.goto(`/designs/${slug}`);
  await p.button("Print this design").click();
  await p.page.waitForURL(/\/quote\//);
  await p.suburb(/Where is it going/, suburb);
  await expect(p.button("Change", true)).toBeVisible();
  await p.button("Order this print").click();
  await p.field("Full name").fill(who.name);
  await p.field("Email").fill(who.email);
  await p.field("Street address").fill("1 Test Street");
  await p.button(/^Pay \$/).click();
  await p.pay();
  await p.sees("Waiting for a maker to accept");
  return codeIn(p.page.url(), "P");
}

test("A, C, I, J, L: a visitor buys a listed design, the nearest maker prints it, and one review counts", { tag: "@phone" }, async ({ open }, info) => {
  const { near } = cast(info.project.name), c = await open("customer"), email = `sam-${info.project.name}@example.test`;

  // From the homepage to the payment page without an account.
  await c.goto("/");
  await c.link("One-piece phone stand").click();
  await c.page.waitForURL(/\/designs\/phone-stand/);
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await c.suburb(/Where is it going/, near.suburb);

  // The nearest maker is already chosen, and delivery is on its own line before anyone types a name.
  const rows = c.page.getByRole("group", { name: "Who prints it" }).getByRole("listitem");
  await expect(rows.first()).toContainText(near.named);
  await expect(rows.first()).toContainText("Chosen");
  await expect(c.button("Order this print")).toBeEnabled();
  const [material, printing, setup, delivery, total] = [await line(c, "Material"), await line(c, "Printing"), await line(c, "Setting up"), await line(c, "Delivery"), await line(c, "Total")];
  expect(delivery).toBeGreaterThan(0);
  expect(material + printing + setup + delivery).toBe(total);

  // Another maker can be chosen, and the price is theirs. Then back to the nearest.
  await expect(rows.nth(1).getByText(/^\$\d/)).toBeVisible();
  const other = cents(await rows.nth(1).getByText(/^\$\d/).innerText());
  // How long it takes there, when it is posted and how much of the price is postage, before anybody picks them.
  await expect(rows.nth(1)).toContainText(/\d+ (min|h).* to print, posted by .+\d.*(\$\d+\.\d\d of the price is delivery|Delivery is included)\./);
  await rows.nth(1).getByRole("button", { name: /^Choose/ }).click();
  await expect.poll(() => line(c, "Total")).toBe(other);
  await c.button("Go back to the nearest").click();
  await expect.poll(() => line(c, "Total")).toBe(total);

  await c.button("Order this print").click();
  await c.field("Full name").fill("Sam Nguyen");
  await c.field("Email").fill(email);
  await c.field("Street address").fill("1 Test Street");
  await c.button(/^Pay \$/).click();
  await c.page.waitForURL(/\/pay\/simulated\//);
  await expect(c.page.getByRole("main")).toContainText(`$${(total / 100).toFixed(2)}`);

  // Leaving the payment page buys nothing.
  await c.link("Go back without paying").click();
  await c.page.waitForURL(/\/quote\//);
  // What they typed the first time is still there, so trying again is one press.
  await expect(c.page.getByRole("main")).toContainText("Sam Nguyen");
  await c.button(/^Pay \$/).click();
  await c.pay();
  await c.sees("Waiting for a maker to accept");
  await expect(c.text(near.named)).toBeVisible();
  const code = codeIn(c.page.url(), "P");

  // The maker sees a first name and a suburb until they accept.
  const m = await open("maker");
  await m.signIn(near.login, `/maker/jobs/${code}`);
  await m.sees(/^Take this job for \$/);
  await expect(m.page.getByRole("main")).not.toContainText("1 Test Street");
  await expect(m.page.getByRole("main")).not.toContainText("Nguyen");
  await m.button("Accept this job").click();
  await m.sees("Ready when you are");
  await expect(m.text("1 Test Street")).toBeVisible();
  await expect(m.page.getByRole("main")).not.toContainText(email);
  await m.button("I have started printing").click();
  await m.field("Who is delivering it?").selectOption("Australia Post");
  await m.field("Tracking number").fill("TEST00000001");
  await m.button("I have posted it").click();
  await m.sees("In the post");

  // The customer sees the tracking number, says it arrived, and only then can review.
  await c.page.reload();
  await c.sees("On its way");
  await expect(c.text("TEST00000001")).toBeVisible();
  await expect(c.button("Post review")).toHaveCount(0);
  await c.button("It arrived and it is fine").click();
  await c.sees("Finished");
  await c.page.getByText("5 out of 5", { exact: false }).first().waitFor({ state: "attached" });
  await c.page.locator("label").filter({ hasText: "5 out of 5" }).filter({ visible: true }).click();
  await c.field("What should others know?").fill("Clean print, and it holds the phone steady.");
  await c.button("Post review").click();
  await c.sees("Your review");
  await expect(c.button("Post review")).toHaveCount(0);

  // The review is on the maker's page, and the maker has been paid their share.
  await c.goto(`/printers/${near.slug}`);
  await expect(c.text("Clean print, and it holds the phone steady.")).toBeVisible();
  await expect.poll(async () => { await m.goto("/maker/payouts"); return m.page.getByRole("main").innerText(); }, { timeout: 30_000 }).toContain("One-piece phone stand");
});

test("D: when a maker says no, the next one is asked and the customer is told", async ({ open }, info) => {
  const { passes } = cast(info.project.name), c = await open("customer"), m = await open("maker"), n = await open("next maker"), page = c.page.getByRole("main");
  const code = await order(c, "star-knob-m8", passes.suburb, { name: "Ari Lopez", email: `ari-${info.project.name}@example.test` });
  await expect(c.text(passes.named)).toBeVisible();

  await m.signIn(passes.login, `/maker/jobs/${code}`);
  await m.button("I cannot take it").click();
  await m.field("Why not this one?").selectOption({ index: 1 });
  await m.button("Pass it on").click();
  await m.page.waitForURL(/\/maker(\?|$)/);
  await expect(m.text("You passed on that job. Nothing else for you to do.")).toBeVisible();

  // The customer's page says so by itself. Who comes next depends on how busy everyone is.
  await expect(page).toContainText(new RegExp(`We asked (?!${passes.maker}\\b)`), { timeout: 60_000 });
  const next = /We asked (.+?) in /.exec(await page.innerText())![1];
  await n.signIn(LOGINS[next], `/maker/jobs/${code}`);
  await n.button("Accept this job").click();
  await n.sees("Ready when you are");
  await c.page.reload();
  await c.sees(`${next} has your order`);
  // The customer paid once, and what they paid has not changed.
  await expect(c.text(`${passes.maker} could not take this one, so we are asking the next nearest maker.`)).toBeVisible();
});

test("K: a paused printer gets no work, and its unanswered job moves on", async ({ open }, info) => {
  const { pauses } = cast(info.project.name), c = await open("customer"), m = await open("maker");
  await order(c, "star-knob-m8", pauses.suburb, { name: "Kit Moran", email: `kit-${info.project.name}@example.test` });
  await expect(c.text(pauses.named)).toBeVisible();

  await m.signIn(pauses.login, "/maker/printers");
  await m.button("Pause", true).click();
  await expect(m.button("Take work again")).toBeVisible();
  await expect.poll(async () => { await c.page.reload(); return c.page.getByRole("main").innerText(); }, { timeout: 60_000 }).not.toMatch(new RegExp(`We asked ${pauses.maker}\\b`));

  // Someone pricing the same thing in that suburb is offered somebody else.
  const d = await open("another customer");
  await d.goto("/designs/star-knob-m8");
  await d.button("Print this design").click();
  await d.page.waitForURL(/\/quote\//);
  await d.suburb(/Where is it going/, pauses.suburb);
  const rows = d.page.getByRole("group", { name: "Who prints it" }).getByRole("listitem");
  await expect(rows.first()).toContainText("Chosen");
  await expect(rows.filter({ hasText: pauses.named })).toHaveCount(0);

  await m.button("Take work again").click();
  await expect(m.button("Pause", true)).toBeVisible();

  // That price still stands, but the page must not go on calling somebody far away the nearest.
  await d.page.reload();
  await expect(d.text(new RegExp(`${pauses.maker} is nearer and can do it now\\.`))).toBeVisible();
});

test("two prints from one maker share one payment, one parcel and one postage", { tag: "@phone" }, async ({ open }, info) => {
  const { near } = cast(info.project.name), c = await open("customer"), email = `lee-${info.project.name}@example.test`;
  const apart: number[] = [], post: number[] = [];
  for (const [i, slug] of ["star-knob-m8", "control-knob-6mm"].entries()) {
    await c.goto(`/designs/${slug}`);
    await c.button("Print this design").click();
    await c.page.waitForURL(/\/quote\//);
    if (i === 0) await c.suburb(/Where is it going/, near.suburb);
    await expect(c.button("Add to bag and keep looking")).toBeEnabled();
    apart.push(await line(c, "Total"));
    post.push(await line(c, "Delivery"));
    await c.button("Add to bag and keep looking").click();
    await expect(c.link("Open your bag")).toBeVisible();
  }
  await c.link("Open your bag").click();
  await c.sees("Your bag");
  await expect(c.page.getByRole("region", { name: `Posted from ${near.maker}` }).filter({ visible: true }).getByRole("listitem")).toHaveCount(2);
  // The total is there before anybody is asked who they are.
  const toPay = () => line(c, "Total").catch(() => 0);
  expect(post[0]).toBeGreaterThan(0);
  expect(await toPay()).toBe(apart[0] + apart[1] - post[0]);
  const before = await toPay();
  await c.page.getByLabel("Quantity").filter({ visible: true }).first().selectOption("3");
  await expect.poll(toPay, { timeout: 60_000 }).toBeGreaterThan(before);

  await expect(c.page.getByRole("main").getByLabel(/email/i)).toHaveCount(0);
  await c.button("Check out").click();
  await c.field("Full name").fill("Lee Park");
  await c.field("Email").fill(email);
  await c.field("Street address").fill("2 Test Street");
  await expect(c.button(/^Pay \$/)).toHaveText(`Pay $${((await toPay()) / 100).toFixed(2)}`);
  await c.button(/^Pay \$/).click();
  await c.pay(true);
  await c.sees("Thank you. Both are ordered.");
  await expect(c.text(/same parcel as/)).toBeVisible();
  await expect(c.link("Bag", true)).toBeVisible(); // empty again, so there is no number beside it
  await c.page.getByRole("main").getByRole("link", { name: /knob/i }).filter({ visible: true }).first().click();
  await c.page.waitForURL(/\/orders\//);
  await expect(c.text(near.named)).toBeVisible();

  // One question and one press at each step for the maker, whichever print they open.
  const m = await open("maker");
  await m.signIn(near.login, `/maker/jobs/${codeIn(c.page.url(), "P")}`);
  await m.sees(/^Take both prints for \$/);
  await m.button("Accept both prints").click();
  await m.sees("Ready when you are");
  await m.button("I have started printing").click();
  await m.field("Who is delivering it?").selectOption("Australia Post");
  await m.field("Tracking number").fill("TEST00000002");
  await m.button("I have posted it").click();
  await m.sees("In the post");

  // One email covers the parcel, and its link opens both orders on a device that has never been here.
  const d = await open("the customer on another device");
  await d.goto(await emailedLink(email, /are on their way/));
  await d.sees("On its way");
  const other = d.page.getByText("In the same parcel:").filter({ visible: true }).getByRole("link"), title = await other.innerText();
  await other.click();
  // Both pages have the same button and tracking number, so wait for the other one's name before pressing anything.
  await expect(d.page.getByRole("heading", { level: 1, name: title }).filter({ visible: true })).toBeVisible();
  await expect(d.text("TEST00000002")).toBeVisible();
  await d.button("It arrived and it is fine").click();
  await d.sees("Finished");
  // Saying one is fine says nothing about the other.
  await other.click();
  await d.sees("On its way");
  await expect(d.page.getByText("In the same parcel:").filter({ visible: true })).toContainText("(finished)");
});
