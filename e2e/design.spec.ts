import { box, cast, codeIn, emailedLink, expect, rows, test, wellMade } from "./kit";

const PHOTO = "public/renders/spur-gear-24.webp";

test("E, F, G: a broken part is redrawn by a designer, approved, paid for and sent to a printer", { tag: "@phone" }, async ({ open }, info) => {
  const { designer, near } = cast(info.project.name), c = await open("customer"), d = await open("designer"), email = `robin-${info.project.name}@example.test`;

  // E: photos and measurements. No account, and nobody asks for an email.
  await c.goto("/brief/fix");
  await c.field("What broke?").fill("Dryer timer gear");
  await c.page.locator('input[type="file"]').first().setInputFiles(PHOTO);
  await c.field(/What does it do/).fill("It turns the timer. Three teeth sheared off, and the shop says the part stopped being made years ago.");
  await c.field(/What did it come off/).fill("Old dryer, about 1998");
  await c.field(/Sizes you can measure/).fill("52 mm across the teeth, 24 teeth, 8 mm shaft");
  await c.field("When do you need it?").selectOption("week");
  await c.field(/Rough budget/).fill("150");
  await c.field("Your first name").fill("Robin Ferris");
  await expect(c.page.getByRole("main").getByLabel(/email/i)).toHaveCount(0);
  await c.page.locator('input[name="fileIds"]').first().waitFor({ state: "attached" });
  await c.button("Choose who to ask").click();
  await c.page.waitForURL(/\/requests\/R-/);
  const code = codeIn(c.page.url(), "R");
  if (!(await c.field(designer.name).isVisible())) await c.button(/who mostly do other work/).click();
  await c.field(designer.name).check();
  await c.button("Send to 1 designer").click();
  await c.sees("Waiting for quotes");
  await expect(c.text(/This page is under Your things/)).toBeVisible();
  await wellMade(c.page, "a brief waiting for quotes");

  // F: the designer sees the photos and a first name, asks a question, and quotes.
  await d.signIn(designer.login, `/designer/requests/${code}`);
  await d.sees("Quote for Robin");
  await expect(d.page.getByRole("main")).not.toContainText("Ferris");
  await d.field(/^Message/).fill("Is the grub screw on the side of the hub?");
  await d.button("Send message").click();
  await expect(d.text("Is the grub screw on the side of the hub?")).toBeVisible();
  await d.field("Your price for the whole job").fill("140");
  await d.field("Days to finish").fill("4");
  await d.field("What they get").fill("The gear redrawn from your photos and sizes, as an STL to print and a STEP file to keep.");
  await d.button("Send quote").click();
  await d.sees("You quoted $140");

  // The customer comes back another day and finds the answer waiting, still without an account.
  await c.goto("/");
  await c.link(/^Your things/).click();
  await c.page.waitForURL(/\/account$/);
  await expect(c.page.getByRole("main")).toContainText("1 quote, from $140.");
  await wellMade(c.page, "what a browser remembers");
  await c.link("Read the quote").click();
  await expect(c.text("Is the grub screw on the side of the hub?")).toBeVisible();
  // Hiring is where they pay, so that is where the email is asked for.
  await c.button(new RegExp(`^Hire ${designer.first} for \\$140`)).click();
  await c.button("Continue to pay $140").click();
  await expect(c.text(/Enter an email address/)).toBeVisible();
  await c.field(/^Email/).fill(email);
  await c.button("Continue to pay $140").click();
  await c.pay();
  await c.goto(`/requests/${code}`);
  await c.sees(/is designing it/);

  await d.page.reload();
  await d.link("Open the project").click();
  await d.page.waitForURL(/\/designer\/projects\/D-/);
  await expect(d.page.getByRole("main")).not.toContainText("Ferris");
  await expect(d.page.getByRole("main")).not.toContainText(email);
  const send = async (file: ReturnType<typeof box>, note: string) => {
    await d.page.locator('input[type="file"]').first().setInputFiles(file);
    await d.page.locator('input[name="fileIds"]').first().waitFor({ state: "attached" });
    await d.field(/^Note to Robin/).fill(note);
    await d.button("Send to Robin").click();
    await d.sees("Robin is checking your files");
  };
  await send(box("gear v1.stl", 41 + Math.random(), 38, 12), "Print it flat, hub up.");

  await c.page.reload();
  await c.sees("Check your design");
  await c.button("Ask for changes").click();
  await c.field("What needs to change?").fill("The screw hole is tight. Could it be 3 mm?");
  await c.button("Ask for changes").click();
  await c.sees(/is making your changes/);
  await d.page.reload();
  await d.sees("Robin asked for changes");
  await send(box("gear v2.stl", 41 + Math.random(), 38, 12), "Screw hole is now 3 mm.");

  // Approving pays the designer, then the same file goes to the printing side with nothing to upload.
  await c.page.reload();
  await expect.poll(async () => { await c.page.reload(); return c.button("Approve this design").isVisible(); }, { timeout: 60_000 }).toBe(true);
  await c.button("Approve this design").click();
  await c.sees(/Approved/);
  await c.button("Print this design").click();
  await c.page.waitForURL(/\/quote\//);
  await expect(c.text("From your design project")).toBeVisible();
  if (await c.page.getByRole("combobox", { name: /Where is it going/ }).filter({ visible: true }).count()) await c.suburb(/Where is it going/, near.suburb);
  await expect(c.button("Order this print")).toBeVisible({ timeout: 120_000 });
  await c.button("Order this print").click();
  await c.field("Full name").fill("Robin Ferris");
  await expect(c.field("Email")).toHaveValue(email);
  await c.field("Street address").fill("5 Test Street");
  await c.button(/^Pay \$/).click();
  await c.pay();
  await c.sees("Waiting for a maker to accept");

  await expect.poll(async () => { await d.goto("/designer/payouts"); return d.page.getByRole("main").innerText(); }, { timeout: 30_000 }).toContain("Dryer timer gear");

  // However long they talk, the newest messages show first and the very first can still be read.
  await rows("insert into messages (id, thread_id, sender, body, created_at) select gen_random_uuid(), t.id, 'customer', 'Note ' || n, now() + n * interval '1 ms' from threads t join design_requests r on r.id = t.request_id, generate_series(1, 500) n where r.code = $1", [code]);
  await c.goto(`/requests/${code}`);
  await expect(c.text("Note 500", true)).toBeVisible();
  await expect(c.text("Is the grub screw on the side of the hub?")).toHaveCount(0);
  await c.link("Show earlier messages").click();
  await expect(c.text("Is the grub screw on the side of the hub?")).toBeVisible();
  await expect(c.link("Show newer messages")).toBeVisible();
});

test("a designer can pass on a brief, nobody else can read it, and the customer asks somebody else", async ({ open }, info) => {
  const { designer } = cast(info.project.name), thing = `Wall mount for a ${info.project.name === "phone" ? "sander" : "drill"}`, next = "Harriet Quon", c = await open("customer"), d = await open("designer"), other = await open("another designer", { expect404: true });
  await c.signIn("customer@fettle.test", "/brief");
  await c.field("What do you need?").fill(thing);
  await c.page.locator('input[type="file"]').first().setInputFiles(PHOTO);
  await c.page.locator('input[name="fileIds"]').first().waitFor({ state: "attached" });
  await c.field("Tell a designer about it").fill("A bracket that holds a cordless drill by its handle on a garage wall, with two screw holes 60 mm apart.");
  // They are signed in, so we know what to call them and where to write.
  await expect(c.field("Your first name")).not.toHaveValue("");
  await c.button("Choose who to ask").click();
  await c.page.waitForURL(/\/requests\/R-/);
  const code = codeIn(c.page.url(), "R");
  if (!(await c.field(designer.name).isVisible())) await c.button(/who mostly do other work/).click();
  await c.field(designer.name).check();
  await c.button("Send to 1 designer").click();
  await c.sees("Waiting for quotes");
  // Their account shows their own photo, which nobody else may open.
  await c.goto("/account");
  await expect.poll(() => c.page.getByRole("listitem").filter({ visible: true }).filter({ hasText: thing }).locator("img").first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);

  await other.signIn("designer3@fettle.test", `/designer/requests/${code}`);
  await expect(other.page.getByText("cordless drill")).toHaveCount(0);

  await d.signIn(designer.login, `/designer/requests/${code}`);
  await d.button("Pass on this one").click();
  await d.sees("You passed on this one");

  // The customer hears about it, and their words and photo go to the next person without writing anything again.
  const link = await emailedLink("customer@fettle.test", new RegExp(`^Nobody has priced ${thing} yet$`));
  await c.goto("/account");
  await c.page.getByRole("listitem").filter({ visible: true }).filter({ hasText: "The designer you asked has not given you a price" }).filter({ hasText: thing }).getByRole("link", { name: "Ask somebody else" }).click();
  await c.sees("They cannot take this one");
  await expect(c.text(`${designer.name} cannot take it on.`)).toBeVisible();
  if (!(await c.field(next).isVisible())) await c.button(/who mostly do other work/).click();
  await c.field(next).check();
  await c.button("Send to 1 designer").click();
  await c.sees("Waiting for quotes");
  await expect(c.text("Cannot take this one")).toBeVisible();

  const elsewhere = await open("the same customer on another device");
  await elsewhere.goto(link);
  await elsewhere.sees(thing);
  await expect.poll(() => elsewhere.page.getByRole("img", { name: /broken|photo|\.(png|jpe?g|webp)/i }).filter({ visible: true }).first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
});
