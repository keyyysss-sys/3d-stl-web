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
  // The link on its own does nothing. Whoever opens it has to be signed in to the account it belongs to.
  const link = await emailedLink(email, /Confirm your email/);
  await phone.goto(link);
  await phone.page.waitForURL(/\/sign-in/);
  await expect(phone.page.getByRole("main")).toContainText("Sign in to finish, so we know the account is yours.");
  await d.goto("/account");
  await expect(d.link("Star knob for an M8 bolt")).toHaveCount(0);
  await d.goto(link);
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

test("an account moves to another email only when somebody opens the link sent there", async ({ open }, info) => {
  const c = await open("customer"), from = `typo-${info.project.name}@example.test`, to = `right-${info.project.name}@example.test`, password = "four words work well";
  await c.goto("/sign-up");
  await c.field("Your name").fill("Mika Lund");
  await c.field("Email").fill(from);
  await c.field("Password").fill(password);
  await c.button("Create account").click();
  await c.page.waitForURL(/\/account/);

  const ask = async (password: string) => {
    await c.goto("/account/settings");
    await c.page.getByText("Use another email").filter({ visible: true }).click();
    await c.field("New email").fill(to);
    await c.field("Your password").fill(password);
    await c.button("Send the link").click();
  };
  await ask("not my password");
  await expect(c.text("That password is not right.")).toBeVisible();
  await ask(password);
  await expect(c.text("Written, but this test site does not send email")).toBeVisible();
  await c.goto("/account/settings");
  await expect(c.text(/is written but not sent/)).toBeVisible();
  await expect(c.text(from)).toBeVisible();
  await wellMade(c.page, "settings while an email change is waiting");

  // They read the message on another device, where nobody is signed in. Until the link is used, the old email is the one that works.
  const phone = await open("their phone"), link = await emailedLink(to, /Confirm your new email/);
  await phone.goto(link);
  await phone.page.waitForURL(/\/sign-in/);
  await phone.field("Email").fill(from);
  await phone.field("Password").fill(password);
  await phone.button("Sign in", true).click();
  await phone.page.waitForURL(/\/verify\/new-email/);
  await expect(phone.text(to)).toBeVisible();
  await wellMade(phone.page, "the page behind the link");
  await phone.button("Use this email").click();
  await phone.page.waitForURL(/\/account\/settings\?moved/);
  const tablet = await open("their tablet");
  await tablet.goto("/sign-in");
  await tablet.field("Email").fill(from);
  await tablet.field("Password").fill(password);
  await tablet.button("Sign in", true).click();
  await expect(tablet.text("do not match an account")).toBeVisible();
  await tablet.field("Email").fill(to);
  await tablet.field("Password").fill(password);
  await tablet.button("Sign in", true).click();
  await tablet.page.waitForURL(/\/account/);
  await c.goto("/account/settings");
  await expect(c.text(to)).toBeVisible();
  await phone.goto(link);
  await expect(phone.text("This link no longer works")).toBeVisible();
});

test("somebody who changes their password is told so, stays signed in here, and is signed out everywhere else", async ({ open }, info) => {
  const c = await open("customer"), other = await open("their old phone"), email = `newword-${info.project.name}@example.test`, before = "four words work well", after = "five other words work well";
  await c.goto("/sign-up");
  await c.field("Your name").fill("Pat Word");
  await c.field("Email").fill(email);
  await c.field("Password").fill(before);
  await c.button("Create account").click();
  await c.page.waitForURL(/\/account/);
  await other.goto("/sign-in");
  await other.field("Email").fill(email);
  await other.field("Password").fill(before);
  await other.button("Sign in", true).click();
  await other.page.waitForURL(/\/account/);

  await c.goto("/account/settings");
  await c.field("Current password").fill(before);
  await c.field("New password").fill(after);
  await c.button("Change password").click();
  await expect(c.text("Password changed. Other devices have been signed out.")).toBeVisible();
  await c.goto("/account/settings");
  await expect(c.text(email)).toBeVisible();
  await other.goto("/account");
  await other.page.waitForURL(/\/sign-in/);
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

test("somebody takes a copy of their information, drops a price they do not want, and deletes their account", { tag: "@phone" }, async ({ open }, info) => {
  const { near } = cast(info.project.name), c = await open("somebody leaving"), email = `leaving-${info.project.name}-${Date.now().toString(36)}@example.test`, password = "four words work well";
  await c.goto("/designs/star-knob-m8");
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await c.suburb(/Where is it going/, near.suburb);
  // Here a suburb is kept for next time. On the price it belongs to the price.
  await c.goto("/printers");
  await c.suburb(/Your suburb or postcode/, near.suburb);
  await expect(c.field(/Change suburb/)).toBeVisible();
  await c.goto("/sign-up");
  await expect(c.text(/18 or older/)).toBeVisible();
  await c.field("Your name").fill("Lea Ving");
  await c.field("Email").fill(email);
  await c.field("Password").fill(password);
  await c.button("Create account").click();
  await c.page.waitForURL(/\/account/);

  // The cookies page lists every cookie there is.
  const names = (await c.page.context().cookies()).map((k) => k.name.replace(/^__Secure-/, "")).sort();
  expect(names).toEqual(["fettle.session_token", "fettle_place", "fettle_visitor"]);
  await c.goto("/cookies");
  for (const name of names) await expect(c.text(name, true)).toBeVisible();
  await c.goto("/account");

  await c.button("Delete Star knob for an M8 bolt").click();
  await c.button("Keep it").click();
  await c.button("Delete Star knob for an M8 bolt").click();
  await c.button("Yes, delete it").click();
  await expect(c.link("Star knob for an M8 bolt")).toHaveCount(0);

  await c.goto("/account/settings");
  const [file] = await Promise.all([c.page.waitForEvent("download"), c.button("Download my information").click()]);
  expect(file.suggestedFilename()).toBe("my-information.json");
  const all = JSON.parse(await (await import("node:fs/promises")).readFile(await file.path(), "utf8"));
  expect(all).toMatchObject({ account: { name: "Lea Ving", email }, orders: [], prices: [] });

  await c.text("Delete my account", true).click();
  await wellMade(c.page, "deleting an account");
  // The last password field on the page. The other two forms have one as well.
  const ask = c.page.locator("form").filter({ hasText: "This cannot be undone" });
  await ask.getByLabel("Your password").fill("not my password at all");
  await c.button("Yes, delete it for good").click();
  await expect(ask).toContainText("That password is not right.");
  await ask.getByLabel("Your password").fill(password);
  await c.button("Yes, delete it for good").click();
  await c.page.waitForURL(/\/sign-in/);
  await expect(c.page.getByRole("main")).toContainText("Your account is deleted");
  expect((await c.page.context().cookies()).filter((k) => /session|visitor|keys|place/.test(k.name)).map((k) => k.name)).toEqual([]);
  await c.field("Email").fill(email);
  await c.field("Password").fill(password);
  await c.button("Sign in", true).click();
  await expect(c.page.getByRole("main")).toContainText("do not match an account");
});
