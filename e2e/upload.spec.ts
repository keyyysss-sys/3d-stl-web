import { box, cast, codeIn, emailedLink, expect, test, wellMade } from "./kit";

test("B: a dropped STL gets its price from a real slicer run, and the price follows the choices", { tag: "@phone" }, async ({ open }, info) => {
  const { near } = cast(info.project.name), c = await open("customer"), phone = info.project.name === "phone";
  await c.goto("/");
  // The upload button on the homepage opens the file picker straight away.
  const size: [number, number, number] = [31.3 + Math.random() / 30, 22.7 + Math.random() / 30, 9.4];
  await c.page.locator('input[type="file"]').first().setInputFiles(box("spacer block.stl", ...size));
  await c.page.waitForURL(/\/quote\//);
  await c.sees("spacer block");
  await expect(c.text("31.3 × 22.7 × 9.4 mm")).toBeVisible();
  await c.suburb(/Where is it going/, near.suburb);
  const total = c.page.getByRole("status").filter({ hasText: /^Total \$/ });
  await expect(total).toBeAttached({ timeout: 90_000 });
  const first = await total.innerText();

  await c.text("How this price was worked out").click();
  await expect(c.text(/prepared by OrcaSlicer 2\.\d/)).toBeVisible();
  await expect(c.text("Printer profile")).toBeVisible();

  await c.button("One more").click();
  await expect.poll(() => total.count().then((n) => n ? total.innerText() : ""), { timeout: 60_000 }).not.toBe(first);
  await c.page.getByRole("radio", { name: /^PETG/ }).first().check();
  await expect(c.text(/ of PETG/)).toBeVisible({ timeout: 90_000 });
  if (phone) await c.page.evaluate(() => scrollTo(0, 0));
  await c.button("Order this print").click();
  await c.field("Full name").fill("Uma Bell");
  await c.field("Email").fill(`uma-${info.project.name}@example.test`);
  await c.field("Street address").fill("3 Test Street");
  await c.button(/^Pay \$/).click();
  await c.pay();
  await c.sees("Waiting for a maker to accept");

  // The maker who is offered it can open the file. A stranger cannot.
  const code = codeIn(c.page.url(), "P"), m = await open("maker", { expect404: true }), s = await open("stranger", { expect404: true });
  await m.signIn(near.login, `/maker/jobs/${code}`);
  await s.goto("/");
  const href = (await m.link(/^Download spacer block/).getAttribute("href"))!;
  expect([await m.gets(href), await s.gets(href)]).toEqual([200, 404]);

  // When the job is over it closes, even in the browser that already has it.
  await m.button("Accept this job").click();
  await m.sees("Ready when you are");
  await m.button("I have started printing").click();
  await m.field("Who is delivering it?").selectOption("Australia Post");
  await m.field("Tracking number").fill("TEST00000009");
  await m.button("I have posted it").click();
  await m.sees("In the post");
  await c.page.reload();
  await c.button("It arrived and it is fine").click();
  await c.sees("Finished");
  expect([await m.gets(href), await c.gets(href)]).toEqual([404, 200]);
});

test("B: a file the slicer cannot price goes to people, and one of their prices can be paid", { tag: "@phone" }, async ({ open }, info) => {
  const { near } = cast(info.project.name), c = await open("customer"), m = await open("maker");
  await c.goto("/upload");
  // A box with half its sides missing has no inside, so no slicer can say what it weighs.
  await c.page.locator('input[type="file"]').first().setInputFiles(box("open cover.stl", 40 + Math.random(), 30, 12, 3));
  await c.page.waitForURL(/\/quote\//);
  // What the slicer found lands while they are typing where it goes, and must not wipe it.
  const going = c.page.getByRole("combobox", { name: /Where is it going/ }).filter({ visible: true });
  await going.fill(near.suburb);
  await expect(c.heading("This one needs a person")).toBeVisible({ timeout: 60_000 });
  await expect(going).toHaveValue(near.suburb);
  await c.page.getByRole("option").filter({ visible: true }).first().click();
  await expect(c.page.getByRole("main").getByLabel(/email/i)).toHaveCount(0);
  await c.button("Ask makers for a price").click();
  await c.sees("Waiting for makers to answer");
  // Being told is there for whoever wants it.
  const email = `cover-${info.project.name}@example.test`;
  await c.button("Email me when somebody answers").click();
  await c.field(/^Email/).fill(email);
  await wellMade(c.page, "asking to be told about a price");
  await c.button("Write to me").click();
  await expect(c.text(`We have kept ${email}, but this test site does not send email.`)).toBeVisible();
  const id = /\/quote\/([\w-]+)/.exec(c.page.url())![1];

  await m.signIn(near.login, "/maker/quotes");
  await m.sees(/open cover/);
  await m.field("Your price to print it").fill("12");
  await m.field(/^Postage to/).fill("9.50");
  await m.field("Working days to make it").fill("2");
  await m.button("Send this price").click();
  await m.sees("Prices you have given");

  expect(await emailedLink(email, /can print open cover/)).toContain(`/q/${id}/`);
  await c.goto(`/quote/${id}`);
  await c.sees(/^1 maker has given you a price/);
  await c.button(`Choose ${near.maker}`).click();
  await expect(c.text(/looked at your part and gave you this price/)).toBeVisible();
  await c.button("Order this print").click();
  await expect(c.field("Email")).toHaveValue(email);
  await c.field("Full name").fill("Tia Shaw");
  await c.field("Street address").fill("4 Test Street");
  await expect(c.button("Pay $21.50")).toBeVisible();
  await c.button("Pay $21.50").click();
  await c.pay();
  await c.sees("Waiting for a maker to accept");
});

test("a file chosen before the page's scripts have loaded is not lost", async ({ open }) => {
  const c = await open("customer");
  // The box has to come once. One that is replaced while the page still arrives takes the chosen file with it.
  const boxes = async (path: string) => (await (await c.page.request.get(path)).text()).match(/<input[^>]*type="file"/g)?.length;
  expect(await boxes("/upload")).toBe(1);
  let go = () => {};
  const chosen = new Promise<void>((r) => { go = r; });
  await c.page.route(/\/_next\/static\/.*\.js/, async (r) => { await chosen; await r.continue(); });
  await c.page.goto("/upload", { waitUntil: "commit" });
  await c.page.locator('input[type="file"]').first().setInputFiles(box("early bird.stl", 21 + Math.random(), 17, 6));
  go();
  await c.page.waitForURL(/\/quote\//, { timeout: 60_000 });
  await c.sees("early bird");
});

test("a file that is not a 3D model is refused with a reason", async ({ open }) => {
  const c = await open("customer");
  await c.goto("/upload");
  await c.page.locator('input[type="file"]').first().setInputFiles({ name: "holiday.stl", mimeType: "model/stl", buffer: Buffer.from("this is not a model") });
  await expect(c.page.getByRole("alert").or(c.text(/could not|not a|cannot/)).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
});
