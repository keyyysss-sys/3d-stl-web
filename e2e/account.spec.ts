import { cast, codeIn, emailedLink, expect, test } from "./kit";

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
