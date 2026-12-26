import { cast, codeIn, emailedLink, expect, test, wellMade } from "./kit";

test("a guest order moves into an account only once its email address is confirmed", async ({ open }, info) => {
  const { near } = cast(info.project.name), c = await open("customer"), email = `ola-${info.project.name}@example.test`, password = "four words work well";
  await c.goto("/designs/star-knob-m8");
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await c.suburb(/Where is it going/, near.suburb);
  await c.button("Order this print").click();
  await c.field("Full name").fill("Ola Berg");
  await c.field("Email").fill(email);
  await c.field("Street address").fill("8 Test Street");
  await c.button(/^Pay \$/).click();
  await c.pay();
  const code = codeIn(c.page.url(), "P");
  await c.sees("Waiting for a maker to accept");

  // The emailed link opens the order on another device. The bare address does not.
  const phone = await open("their phone", { expect404: true });
  await phone.goto(`/orders/${code}`);
  await expect(phone.page.getByRole("main")).not.toContainText("8 Test Street");
  await phone.goto(await emailedLink(email, /We have your order/));
  await phone.page.waitForURL(new RegExp(`/orders/${code}`));
  await phone.sees("Waiting for a maker to accept");

  // Someone who signs up with that address elsewhere sees nothing until they prove it is theirs.
  const d = await open("their laptop");
  await d.goto("/sign-up");
  await d.field("Your name").fill("Ola Berg");
  await d.field("Email").fill(email);
  await d.field("Password").fill(password);
  await d.button("Create account").click();
  await d.page.waitForURL(/\/account/);
  await expect(d.page.getByRole("link", { name: "Star knob for an M8 bolt" })).toHaveCount(0);
  await d.goto(await emailedLink(email, /Confirm your email/));
  await d.page.waitForURL(/\/account/);
  await d.goto("/account");
  await expect(d.link("Star knob for an M8 bolt")).toBeVisible();

  // A forgotten password, by the emailed link.
  const e = await open("their tablet");
  await e.goto("/forgot");
  await e.field("Email").fill(email);
  await e.page.getByRole("main").getByRole("button").filter({ visible: true }).last().click();
  await e.goto(await emailedLink(email, /Choose a new password/));
  await e.field(/password/i).fill("another four word phrase");
  await e.page.getByRole("main").getByRole("button").filter({ visible: true }).last().click();
  await e.page.waitForURL((u) => !u.pathname.startsWith("/reset"));
  if (!/\/account/.test(e.page.url())) {
    await e.goto("/sign-in");
    await e.field("Email").fill(email);
    await e.field("Password").fill("another four word phrase");
    await e.button("Sign in", true).click();
    await e.page.waitForURL(/\/account/);
  }
  await expect(e.link("Star knob for an M8 bolt")).toBeVisible();
});

test("the search box sends each kind of request to the right place", async ({ open }) => {
  const c = await open("customer");
  for (const [words, url] of [
    ["I need a replacement gear for my washing machine.", /\/brief\/fix/],
    ["I want somebody to design a custom phone mount.", /\/brief/],
    ["I have an STL file and need someone nearby to print it.", /\/upload|\/printers/],
    ["I want to recreate this broken plastic component.", /\/brief\/fix/],
    ["planter", /\/designs/],
  ] as const) {
    await c.goto("/");
    await c.field("What do you need?").fill(words);
    await c.button("Search").click();
    await c.page.waitForURL((u) => u.pathname !== "/" && u.pathname !== "/search");
    expect(c.page.url(), words).toMatch(url);
  }
});

test("a visitor keeps things for later without an account, and can clear them from a shared computer", async ({ open }) => {
  const c = await open("visitor"), s = await open("somebody else");
  await c.goto("/designers/noor-haddad");
  await c.button("Save for later").click();
  await expect(c.button("Saved. Remove it")).toBeVisible();
  await c.goto("/designs/plant-labels");
  await c.button("Save for later").click();
  await expect(c.button("Saved. Remove it")).toBeVisible();
  // With nothing but saved things there is no order to show, so the link goes straight to them.
  await c.link("Your things").click();
  await c.page.waitForURL(/\/account\/saved/);
  await expect(c.page.getByRole("main").getByRole("link", { name: "Noor Haddad" }).filter({ visible: true }).first()).toBeVisible();
  await wellMade(c.page, "saved without an account");
  await s.goto("/account");
  await s.page.waitForURL(/\/sign-in/);

  // Asking for a price is enough to be remembered. Clearing the list forgets that too.
  await c.goto("/brief");
  await c.field("What do you need?").fill("Hook for a garden hose");
  await c.field("Tell a designer about it").fill("A hook that holds a coiled garden hose on a brick wall.");
  await c.field("Your first name").fill("Kit");
  await c.button("Choose who to ask").click();
  await c.page.waitForURL(/\/requests\/R-/);
  const brief = new URL(c.page.url()).pathname;
  await c.goto("/account");
  await expect(c.link("Hook for a garden hose")).toBeVisible();
  await c.button("Clear this list").click();
  await c.button("Yes, clear it").click();
  await c.page.waitForURL((u) => u.pathname === "/");
  await c.goto(brief);
  await c.sees("We cannot open that brief here");
  await c.goto("/account");
  await c.page.waitForURL(/\/sign-in/);
});
