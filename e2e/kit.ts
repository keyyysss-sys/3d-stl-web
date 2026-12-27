import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import pg from "pg";
import { BASE, DATABASE, PASSWORD } from "./settings";

export { expect };
export type Name = string | RegExp;

/**
 * One person at one browser. Everything looks for what is visible, because Next keeps the last few pages
 * mounted and hidden after you move on, and a person cannot press what they cannot see.
 */
export function person(page: Page) {
  const seen = { visible: true };
  const me = {
    page,
    goto: (path: string) => page.goto(path),
    button: (name: Name, exact = false) => page.getByRole("button", { name, exact }).filter(seen).first(),
    link: (name: Name, exact = false) => page.getByRole("link", { name, exact }).filter(seen).first(),
    field: (name: Name, exact = false) => page.getByLabel(name, { exact }).filter(seen).first(),
    heading: (name: Name, exact = false) => page.getByRole("heading", { name, exact }).filter(seen).first(),
    text: (t: Name, exact = false) => page.getByText(t, { exact }).filter(seen).first(),
    /** Types into a suburb box and takes the first match. */
    async suburb(label: Name, words: string) {
      await page.getByRole("combobox", { name: label }).filter(seen).first().fill(words);
      await page.getByRole("listbox").filter(seen).getByRole("option").first().click();
    },
    async signIn(email: string, next = "/account") {
      await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
      await me.field("Email").fill(email);
      await me.field("Password").fill(PASSWORD);
      await me.button("Sign in", true).click();
      await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
    },
    /** Pays on the page that stands in for Stripe when payments are simulated. One order opens by itself; several are listed. */
    async pay(several = false) {
      await page.waitForURL(/\/pay\/simulated\//);
      await me.button("Pretend I paid").click();
      await page.waitForURL(several ? /\/checkout\/done/ : /\/(orders|requests)\//);
    },
    async sees(what: Name) { await expect(me.heading(what)).toBeVisible(); },
    /** What this person's own browser shows for an address, which may be something it kept from earlier. */
    gets: (path: string) => page.evaluate((u) => fetch(u).then((r) => r.status), path),
    /** What the site answers them now. */
    isSent: async (path: string) => (await page.request.get(path)).status(),
  };
  return me;
}
export type Person = ReturnType<typeof person>;

let address = 0;
/** Whether an address is the picture of a design that has been taken down since. Another test may do that while a page is open. */
async function takenDown(url: string): Promise<boolean> {
  const id = /\/api\/files\/([0-9a-f-]{36})/.exec(decodeURIComponent(url))?.[1];
  return !!id && (await rows("select 1 from designs where image_file_id = $1 and status = 'hidden'", [id])).length > 0;
}

type Fixtures = { open: (who: string, opts?: { expect404?: boolean; /** Its connection is going to drop. */ expectDrops?: boolean }) => Promise<Person> };

export const test = base.extend<Fixtures>({
  /** Opens a separate browser for each person, and fails the test if any page complained in the console. */
  open: async ({ browser }, give, info) => {
    const said: { what: string; url: string }[] = [], contexts: { close(): Promise<void> }[] = [];
    await give(async (who, opts = {}) => {
      // Everyone comes from their own address, as they would in life. The site limits sign-ins and sign-ups per address.
      const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.${info.parallelIndex}.${info.workerIndex % 250}.${++address % 250}` } });
      contexts.push(context);
      const page = await context.newPage();
      const note = (s: string, url = "") => { if (!/GPU stall|swiftshader|GroupMarkerNotSet/i.test(s) && !(opts.expect404 && /status of 404/.test(s)) && !(opts.expectDrops && /net::ERR_CONNECTION_RESET/.test(s))) said.push({ what: `${who} at ${new URL(page.url()).pathname}: ${s.slice(0, 400)} ${url}`, url }); };
      page.on("console", (m) => ["error", "warning"].includes(m.type()) && note(m.text(), m.location().url));
      page.on("pageerror", (e) => note(`uncaught ${String(e)}`));
      page.on("dialog", (d) => void d.accept());
      return person(page);
    });
    for (const [i, c] of contexts.entries()) {
      if (info.status !== info.expectedStatus) for (const p of (c as unknown as { pages(): Page[] }).pages()) await p.screenshot({ path: info.outputPath(`person-${i + 1}.png`), fullPage: true }).catch(() => {});
      await c.close();
    }
    const real = [];
    for (const s of said) if (!(/status of 404/.test(s.what) && (await takenDown(s.url)))) real.push(s.what);
    expect(real, "nothing complained in the browser console").toEqual([]);
  },
});

/** The demo makers, by the name on their tag. */
export const LOGINS: Record<string, string> = Object.fromEntries(["Dana", "Priya", "Marcus", "Jo", "Lachlan", "Aila", "Tomasz"].map((name, i) => [name, `maker${i ? i + 1 : ""}@fettle.test`]));
/** `named` finds a short name as a whole word, so that Jo is not found in "job". */
const who = (suburb: string, maker: string) => ({ suburb, maker, named: new RegExp(`\\b${maker}\\b`), login: LOGINS[maker], slug: maker.toLowerCase() });

/** Which people and places each screen size uses, so tests running side by side do not get in each other's way. */
export const cast = (project: string) => project === "phone"
  ? { near: who("Marrickville", "Priya"), passes: who("West End QLD", "Jo"), pauses: who("Moonah", "Aila"), designer: { name: "Marchetti Mechanical", first: "Marchetti", login: "designer2@fettle.test" } }
  : { near: who("3056", "Dana"), passes: who("Fremantle", "Lachlan"), pauses: who("Dickson", "Tomasz"), designer: { name: "Noor Haddad", first: "Noor", login: "designer@fettle.test" } };

/** Reads the test database directly, for the few things a browser cannot show, such as an email nobody sent. */
export async function rows<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: DATABASE });
  await db.connect();
  try { return (await db.query(text, params)).rows as T[]; } finally { await db.end(); }
}

/** The link inside the newest email of a kind. With no Resend key the emails are held, never sent. */
export async function emailedLink(to: string, about: RegExp): Promise<string> {
  let link = "";
  await expect.poll(async () => {
    const found = await rows<{ subject: string; text_body: string; status: string }>("select subject, text_body, status from emails where lower(to_email) = lower($1) order by created_at desc", [to]);
    const mail = found.find((m) => about.test(m.subject));
    link = mail?.text_body.match(new RegExp(`${BASE}/\\S+`))?.[0] ?? "";
    return mail?.status;
  }, { message: `an email to ${to} about ${about}` }).toBe("held");
  return link;
}

/** Nothing may be wider than the screen, and no page may break WCAG 2.2 AA in a way a machine can see. */
export async function wellMade(page: Page, label: string) {
  // The footer waits for the last part of a page. If it comes while the check below is looking, the check takes its background for white.
  await expect(page.locator(".hold").filter({ visible: true }), `${label} is still loading`).toHaveCount(0);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect.soft(over, `${label} is wider than the screen`).toBeLessThanOrEqual(0);
  // Every picture has to arrive, also the ones nobody has scrolled to yet.
  const missing = await page.evaluate(async () => {
    const shown = [...document.images].filter((i) => i.getClientRects().length);
    for (const i of shown) i.loading = "eager";
    await Promise.all(shown.map((i) => i.decode().catch(() => null)));
    return shown.filter((i) => !i.naturalWidth).map((i) => i.currentSrc || i.src);
  });
  const lost = [];
  for (const url of missing) if (!(await takenDown(url))) lost.push(url);
  expect.soft(lost, `${label} has pictures that do not load`).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join(" , ")}`), `${label} has accessibility problems`).toEqual([]);
}

/** A box as an STL. Odd sizes make its contents unique, so its price cannot come from an earlier slicer run. Leave out `sides` to close it. */
export function box(name: string, x: number, y: number, z: number, sides = 6) {
  const p = (i: number) => [i & 1 ? x : 0, i & 2 ? y : 0, i & 4 ? z : 0];
  const tris = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].slice(0, sides).flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);
  const buffer = Buffer.alloc(84 + tris.length * 50);
  buffer.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => t.flatMap(p).forEach((v, k) => buffer.writeFloatLE(v, 84 + i * 50 + 12 + k * 4)));
  return { name, mimeType: "model/stl", buffer };
}
/** The dollars and cents in a piece of text, in cents. */
export const cents = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, "")) * 100);
export const codeIn = (url: string, letter: string) => new RegExp(`${letter}-\\w+`).exec(url)![0];
