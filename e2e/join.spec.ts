import { emailedLink, expect, test } from "./kit";

const PHOTO = "public/renders/key-tray.webp";

test("H: a new printer owner joins, sets up payouts, is checked by staff, and shows up for customers", { tag: "@phone" }, async ({ open }, info) => {
  const p = await open("new maker"), name = `Test Bench ${info.project.name}`, email = `bench-${info.project.name}@example.test`;
  // They try on a name tag before they have an account, and it is waiting for them when they do.
  await p.goto("/sell");
  await p.field("What should people call you?").fill("Jules");
  await p.field("What are you into?").selectOption({ label: "Bikes" });
  await p.page.locator("label").filter({ hasText: /^Pink$/ }).filter({ visible: true }).click();
  await p.button("Set up your workshop").click();
  await p.page.waitForURL(/sign-up/);
  await p.field("Your name").fill("Jules Okafor");
  await p.field("Email").fill(email);
  await p.field("Password").fill("four words work well");
  await p.button("Create account").click();
  await p.page.waitForURL(/\/sell\/start/);
  await expect(p.field("What should people call you?")).toHaveValue("Jules");
  await expect(p.page.getByRole("checkbox", { name: "Bikes", exact: true })).toBeChecked();
  await expect(p.page.getByRole("radio", { name: "Pink", exact: true })).toBeChecked();

  await p.field("What should people call you?").fill(name);
  for (const h of ["Gardening", "Music", "Space", "Woodwork"]) await p.page.locator("label").filter({ hasText: new RegExp(`^${h}$`) }).filter({ visible: true }).click();
  await expect(p.page.getByRole("checkbox", { name: "Cooking", exact: true }), "five is the most").toBeDisabled();
  await p.field("A few words about you").fill("One enclosed printer in a vented shed. I check every part before it leaves.");
  await p.field("Street address").fill("7 Test Lane");
  await p.suburb("Suburb", "Fitzroy");
  await p.page.context().grantPermissions(["geolocation"]);
  await p.page.context().setGeolocation({ latitude: -37.79812, longitude: 144.97834, accuracy: 20 });
  await p.button("Use where I am now").click();
  await expect(p.text("the spot your device gave us")).toBeVisible();
  await p.field("People can collect from me").check();
  await p.button("Save and go on").click();

  await p.field("Which printer is it?").selectOption({ label: "Bambu Lab P1S" });
  await p.field("What do you call it?").fill("Shed one");
  await p.page.getByRole("checkbox", { name: "PLA", exact: true }).check();
  await p.field("Price per kilo").fill("38");
  await p.page.getByRole("group", { name: /Colours you have/ }).first().getByText("Black", { exact: true }).click();
  await p.field("Per printing hour").fill("3.60");
  await p.field("To set up a job").fill("4.50");
  await p.button("Add this printer").click();
  await expect(p.link("Add another printer")).toBeVisible();
  await p.link("Go on").click();

  await p.field("What it is called").fill("Parcel post");
  await p.page.getByRole("textbox", { name: "Price", exact: true }).fill("10.60");
  await p.field("Up to").fill("1000");
  await p.field("Longest side").fill("350");
  await p.field("Quickest").fill("2");
  await p.field("Slowest").fill("5");
  await p.button("Save and go on").click();

  // Nobody says where the money goes, or goes live, with an address they have not shown to be theirs.
  await expect(p.text("Confirm your email first")).toBeVisible();
  await expect(p.button("Set up payouts")).toHaveCount(0);
  await p.goto(await emailedLink(email, /Confirm your email/));
  await p.page.waitForURL(/\/account/);
  await p.goto("/sell/start?step=payouts");
  await p.button("Set up payouts").click();
  await p.page.waitForURL(/simulated-onboarding/);
  await p.page.getByRole("main").getByRole("button").filter({ visible: true }).last().click();
  await p.page.waitForURL(/\/sell\/start/);
  await expect(p.text("Ready to send?")).toBeVisible();

  await p.button("Send for checking").click();
  await expect(p.text("We are checking").first()).toBeVisible();

  // Not public yet.
  const c = await open("customer");
  await c.goto("/printers");
  await expect(c.page.getByRole("link", { name })).toHaveCount(0);

  const staff = await open("staff");
  await staff.signIn("support@fettle.test", "/admin/checks");
  const row = staff.page.getByRole("listitem").filter({ visible: true }).filter({ has: staff.page.getByRole("heading", { name, exact: true }) });
  await row.getByRole("button", { name: "Pass this printer" }).click();
  await expect(row.getByText("Passed")).toBeVisible();
  await row.getByRole("button", { name: "Approve this maker" }).click();
  await expect(row).toHaveCount(0);

  await c.goto("/printers");
  await c.link(name).click();
  await c.sees(name);
  await expect(c.page.getByRole("main")).not.toContainText("7 Test Lane");
  // The page and everything sent with it, not only what can be read on screen.
  expect(await c.page.content()).not.toMatch(/37\.798|144\.978/);
  await expect(c.page.getByRole("main")).toContainText("Fitzroy");
  // Whoever shares a hobby can find them by it.
  await c.goto("/into/woodwork");
  await expect(c.link(name)).toBeVisible();
});

test("a student joins with a service and class work, confirms their school email, and is listed first", async ({ open }, info) => {
  const p = await open("student"), name = `Test Studio ${info.project.name}`, email = `studio-${info.project.name}@example.test`, school = `studio-${info.project.name}@student.example.edu.au`;
  await p.goto("/offer-design");
  await p.link("Join as a student").click();
  await p.page.waitForURL(/sign-up/);
  await p.field("Your name").fill("Mika Tran");
  await p.field("Email").fill(email);
  await p.field("Password").fill("four words work well");
  await p.button("Create account").click();
  await p.page.waitForURL(/\/offer-design\/start/);

  await p.field("What should people call you?").fill(name);
  await p.field("What you do, in one line").fill("Clips, brackets and covers that fit the first time");
  await p.suburb("Suburb", "Fitzroy");
  await expect(p.page.getByRole("radio", { name: "Yes, right now" })).toBeChecked();
  await p.field("What are you studying?").fill("Industrial design");
  await p.field("Where?", true).fill("Example College");
  await p.field("School email").fill("someone@gmail.com");
  await p.page.getByRole("checkbox", { name: /^CAD design/ }).check();
  await p.field("Smallest project you take").fill("80");
  await p.field(/^About you/).fill("I draw small plastic parts for old appliances and garden gear.");
  await p.field(/^Software you use/).fill("FreeCAD");
  await p.button("Save and go on").click();
  await expect(p.text(/It has to end in \.edu\.au/)).toBeVisible();
  await p.field("School email").fill(school);
  await p.button("Save and go on").click();

  await expect(p.text("One more step to be listed as a student")).toBeVisible();
  // They read that mailbox somewhere else, where they are not signed in.
  const mailbox = await open("the school mailbox");
  await mailbox.goto(await emailedLink(school, /Confirm that you are a student/));
  await mailbox.button("Yes, I study there").click();
  await expect(mailbox.text(`${name} is listed as a student.`)).toBeVisible();

  await p.field("What is it called?").fill("Redraw a small broken part");
  await p.field("Price", true).fill("90");
  await p.field("Days to finish").fill("4");
  await p.field("What is included").fill("An STL and a STEP file, and one check against your measurements.");
  await p.button("Add this service").click();
  await p.link("Go on").click();
  await p.sees("Show what you have made");

  await p.page.locator('input[type="file"]').first().setInputFiles(PHOTO);
  await p.page.locator('input[name="imageFileId"]').first().waitFor({ state: "attached" });
  await p.field("What is it?").fill("Key tray");
  await p.button("Add this piece").click();
  await p.link("Go on").click();
  await p.link("Do this later").click();
  await p.sees("Ready to send?");

  await p.goto(await emailedLink(email, /Confirm your email/));
  await p.page.waitForURL(/\/account/);
  await p.goto("/offer-design/start?step=check");
  await p.button("Send for checking").click();
  await expect(p.text("We are checking").first()).toBeVisible();

  const staff = await open("staff");
  await staff.signIn("support@fettle.test", "/admin/checks");
  const row = staff.page.getByRole("listitem").filter({ visible: true }).filter({ has: staff.page.getByRole("heading", { name, exact: true }) });
  await row.getByRole("button", { name: /^Approve/ }).click();
  await expect(row).toHaveCount(0);

  const c = await open("customer");
  await c.goto("/designers");
  const students = c.page.getByRole("region", { name: "Students" });
  await expect(students).toContainText("We list students first");
  await expect(students.getByRole("link", { name, exact: true })).toBeVisible();
  expect((await c.page.getByRole("region", { name: "Hobbyists and working designers" }).innerText())).not.toContain(name);
  await students.getByRole("link", { name, exact: true }).click();
  await expect(c.text("Redraw a small broken part")).toBeVisible();
  await expect(c.page.getByRole("main")).toContainText("Student: Industrial design, Example College");
  // The page and everything sent with it. Nobody but them and our staff may have the address.
  expect(await c.page.content()).not.toContain(school);
});
