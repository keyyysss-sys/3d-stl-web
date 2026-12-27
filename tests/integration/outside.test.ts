import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/resend/route";
import { auspostTrouble } from "@/server/delivery/auspost";
import { readEmail } from "@/server/admin/desk";
import { sendHeldEmail } from "@/server/admin/service";
import { db, schema } from "@/server/db";
import { deliverEmail, sendEmail, verifyResend, type EmailContent } from "@/server/email/outbox";
import { resetEnvForTests } from "@/server/env";
import { checkoutQuotes } from "@/server/orders/checkout";
import { getQuote, updateQuote } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { contact, home, openShop, priced } from "./shop";
import { drain, maker, user, visitor } from "./world";

/** Services we do not run, played by stand-ins that follow what each service publishes about itself. */
const stripe = openShop();

const KEYS = { RESEND_API_KEY: "re_test", RESEND_WEBHOOK_SECRET: "whsec_C2FVsBQIhrscChlQIMV+b5sSYspob7oD", EMAIL_FROM: "Fettle <orders@example.test>", SUPPORT_EMAIL: "help@example.test", AUSPOST_API_KEY: "ap_test" };
const before = Object.fromEntries(Object.keys(KEYS).map((k) => [k, process.env[k]]));
const configure = (values: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(values)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  resetEnvForTests();
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * Resend, from its own API description (github.com/resend/resend-openapi): a repeated key gets the first success back for a
 * day and sends nothing, a different message under the same key is refused, and a request that failed is not remembered.
 */
type Mail = { id: string; from: string; to: string[]; reply_to?: string; subject: string; html: string; text: string };
let sent: Mail[] = [], remembered = new Map<string, { id: string; body: string }>(), trouble: ("lost" | number)[] = [];
const resend = async (init: RequestInit): Promise<Response> => {
  const h = new Headers(init.headers), key = h.get("idempotency-key") ?? "", body = String(init.body), now = trouble.shift();
  if (h.get("authorization") !== `Bearer ${KEYS.RESEND_API_KEY}`) return json(401, { name: "invalid_api_key", message: "API key is invalid", statusCode: 401 });
  if (typeof now === "number") return json(now, { name: now === 429 ? "rate_limit_exceeded" : now === 422 ? "validation_error" : "internal_server_error", message: "Stand-in trouble", statusCode: now });
  if (!key || key.length > 256) return json(400, { name: "invalid_idempotency_key", message: "Bad key", statusCode: 400 });
  const first = remembered.get(key), m = JSON.parse(body) as Mail;
  if (first && first.body !== body) return json(409, { name: "invalid_idempotent_request", message: "Same key, different body", statusCode: 409 });
  if (!m.from || !m.to?.length || !m.subject) return json(422, { name: "missing_required_field", message: "Missing field", statusCode: 422 });
  const id = first?.id ?? randomUUID();
  if (!first) { remembered.set(key, { id, body }); sent.push({ ...m, id }); }
  if (now === "lost") throw new TypeError("fetch failed");
  return json(200, { id });
};

/** Australia Post's postage calculator, from its public guide. Sizes are whole centimetres and weights are kilograms. */
let asked: URL[] = [], postDown = false;
const SERVICES = [["AUS_PARCEL_REGULAR", "Parcel Post", "11.15", "Delivered in 2-4 business days"], ["AUS_PARCEL_EXPRESS", "Express Post", "14.65", "Delivered next business day"], ["AUS_PARCEL_REGULAR_SATCHEL_SMALL", "Parcel Post Small Satchel", "9.70", "Delivered in 2-4 business days"]];
const auspost = async (url: URL, init: RequestInit): Promise<Response> => {
  asked.push(url);
  if (postDown) return json(503, {});
  if (new Headers(init.headers).get("auth-key") !== KEYS.AUSPOST_API_KEY) return json(403, { error: { errorMessage: "Forbidden" } });
  if (url.pathname.endsWith("/service.json")) return json(200, { services: { service: SERVICES.map(([code, name, price]) => ({ code, name, price })) } });
  const s = SERVICES.find(([code]) => code === url.searchParams.get("service_code"));
  return s ? json(200, { postage_result: { service: s[1], delivery_time: s[3], total_cost: s[2], costs: { cost: { item: s[1], cost: s[2] } } } }) : json(404, { error: { errorMessage: "Please enter a valid Service code." } });
};

const real = globalThis.fetch;
beforeEach(() => {
  configure(KEYS);
  [sent, remembered, trouble, asked, postDown] = [[], new Map(), [], [], false];
  vi.stubGlobal("fetch", async (to: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(to instanceof Request ? to.url : to);
    if (url.host === "api.resend.com") return init.method === "POST" && url.pathname === "/emails" ? resend(init) : json(405, {});
    if (url.host === "digitalapi.auspost.com.au" && url.pathname.startsWith("/postage/parcel/domestic/")) return auspost(url, init);
    if (url.hostname === "127.0.0.1") return real(to, init);
    throw new Error(`nothing should call ${url}`);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  configure(before);
});

describe("email through Resend", () => {
  const write = (patch: Partial<EmailContent> = {}) => sendEmail(db, { kind: "order-printing", to: "sam@example.test", subject: "Your bracket is being printed", body: ["It is on the printer now."], action: { label: "See your order", url: "https://example.test/o/P-1/key" }, dedupeKey: `t:${randomUUID()}`, ...patch });
  const row = async () => (await db.select().from(schema.emails).orderBy(schema.emails.createdAt))[0];
  /** What Resend posts to us afterwards. */
  const report = async (type: string, id: string, more: object = {}, o: { at?: number; secret?: string; after?: string } = {}) => {
    const body = JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: id, from: KEYS.EMAIL_FROM, to: ["sam@example.test"], subject: "x", ...more } }), at = String(o.at ?? Math.floor(Date.now() / 1000)), msg = `msg_${randomUUID()}`;
    const sign = createHmac("sha256", Buffer.from((o.secret ?? KEYS.RESEND_WEBHOOK_SECRET).slice(6), "base64")).update(`${msg}.${at}.${body}`).digest("base64");
    return (await POST(new Request("http://localhost/api/webhooks/resend", { method: "POST", headers: { "svix-id": msg, "svix-timestamp": at, "svix-signature": `v1,${sign}` }, body: body + (o.after ?? "") }))).status;
  };

  it("sends each message once, from our address, with somewhere to reply", async () => {
    await write({ dedupeKey: "one" });
    expect(await write({ dedupeKey: "one" })).toBe(false);
    await drain();
    expect(sent).toMatchObject([{ from: "Fettle <orders@example.test>", to: ["sam@example.test"], reply_to: "help@example.test", subject: "Your bracket is being printed", text: expect.stringContaining("https://example.test/o/P-1/key") }]);
    expect(await row()).toMatchObject({ status: "sent", providerId: sent[0].id, textBody: expect.stringContaining("on the printer") });
    await deliverEmail((await row()).id);
    expect(sent).toHaveLength(1);
  });

  it("does not send twice when the answer gets lost, tries again when Resend is busy, and stops when it says no", async () => {
    await write();
    const { id } = await row();
    trouble = ["lost", 429, 500];
    for (const why of [/fetch failed/, /429/, /500/]) await expect(deliverEmail(id)).rejects.toThrow(why);
    expect(await row()).toMatchObject({ status: "queued", attempts: 3 });
    await deliverEmail(id);
    expect([sent.length, (await row()).status]).toEqual([1, "sent"]);

    await write({ to: "nobody", dedupeKey: "two" });
    trouble = [422];
    const [bad] = await db.select().from(schema.emails).where(eq(schema.emails.dedupeKey, "two"));
    await deliverEmail(bad.id);
    expect((await db.select().from(schema.emails).where(eq(schema.emails.id, bad.id)))[0]).toMatchObject({ status: "failed", lastError: expect.stringContaining("422") });
  });

  it("really sends a failed one again when staff ask, and does not listen to reports about the first try", async () => {
    const ada = { id: (await user("Ada", "admin")).id, role: "admin" as const };
    await write();
    await drain();
    expect(await report("email.failed", sent[0].id, { failed: { reason: "reached_daily_quota" } })).toBe(200);
    expect(await row()).toMatchObject({ status: "failed", lastError: "reached_daily_quota" });
    expect(await readEmail((await row()).id)).toMatchObject({ canSend: true });
    await sendHeldEmail(ada, (await row()).id);
    await drain();
    expect(sent).toHaveLength(2);
    expect(await row()).toMatchObject({ status: "sent", providerId: sent[1].id, lastError: null });
    await report("email.failed", sent[0].id, { failed: { reason: "reached_daily_quota" } });
    expect((await row()).status).toBe("sent");
  });

  it("forgets a link that works like a password, and never sends the empty shell of it", async () => {
    const ada = { id: (await user("Ada", "admin")).id, role: "admin" as const };
    await write({ kind: "reset-password", subject: "Choose a new password", action: { label: "Choose it", url: "https://example.test/reset?token=secret" } });
    await drain();
    expect(sent[0].text).toContain("token=secret");
    expect(JSON.stringify(await row())).not.toContain("secret");
    await report("email.failed", sent[0].id, { failed: { reason: "domain_not_verified" } });
    expect(await readEmail((await row()).id)).toMatchObject({ canSend: false });
    await expect(sendHeldEmail(ada, (await row()).id)).rejects.toThrow(/private link/);
    await drain();
    expect(sent).toHaveLength(1);
  });

  it("believes a report only when Resend signed it just now", async () => {
    // The worked example in Svix's own tests. Resend's webhooks are Svix's.
    const h = new Headers({ "svix-id": "msg_27UH4WbU6Z5A5EzD8u03UvzRbpk", "svix-timestamp": "1649367553", "svix-signature": "v1,AAAA v1,tZ1I4/hDygAJgO5TYxiSd6Sd0kDW6hPenDe+bTa3Kkw=" }), body = '{"email":"test@example.com","username":"test_user"}';
    expect([verifyResend(h, body, 1649367553_000), verifyResend(h, `${body} `, 1649367553_000), verifyResend(h, body)]).toEqual([true, false, false]);
    await write();
    await drain();
    const [{ id }] = sent, old = Math.floor(Date.now() / 1000) - 400;
    expect([await report("email.bounced", id, {}, { secret: "whsec_c29tZWJvZHkgZWxzZQ==" }), await report("email.bounced", id, {}, { at: old }), await report("email.bounced", id, {}, { after: " " })]).toEqual([400, 400, 400]);
    expect((await row()).status).toBe("sent");
    expect(await report("email.delivered", id)).toBe(200);
    expect((await row()).status).toBe("delivered");
    // Things we did not ask about are taken and ignored.
    expect([await report("email.opened", id), await report("suppression.added", id)]).toEqual([200, 200]);
    expect((await row()).status).toBe("delivered");
  });

  it.each([
    ["email.bounced", { bounce: { type: "Permanent", subType: "General", message: "No such mailbox." } }, "No such mailbox."],
    ["email.suppressed", { suppressed: { type: "OnAccountSuppressionList", message: "The address bounced before." } }, "The address bounced before."],
    ["email.complained", {}, expect.stringMatching(/marked it as spam/)],
  ])("shows staff why somebody did not get it: %s", async (type, more, why) => {
    await write();
    await drain();
    await report(type, sent[0].id, more);
    expect(await row()).toMatchObject({ status: "bounced", lastError: why });
    // Reports can overtake each other. This one is final.
    await report("email.delivered", sent[0].id);
    expect((await row()).status).toBe("bounced");
  });
});

describe("live prices from Australia Post", () => {
  const options = async (v: Parameters<typeof getQuote>[0], id: string) => (await quoteView(v, id)).deliveries.map((o) => [o.label, o.priceCents]);

  it("are offered next to the maker's own for that very parcel, and never guessed", async () => {
    await maker("Coburg Prints", "coburg vic");
    // Answers are remembered for a while, so this one goes to a suburb no other test here sends to.
    const v = visitor(), q = await priced(v, {}, "carlton north vic");
    expect(await options(v, q.id)).toContainEqual(["Australia Post Express Post", 1465]);
    // The satchel is cheaper, but only two services come without a size of their own to respect.
    expect((await options(v, q.id)).flat()).not.toContain("Australia Post Parcel Post Small Satchel");
    // The part is 40.3 by 30.25 by 25.17 mm and weighs 13 g. The box around it adds 4 cm each way and 120 g.
    const sizes = Object.fromEntries(asked[0].searchParams);
    expect(sizes).toMatchObject({ from_postcode: "3058", to_postcode: "3054", length: "9", width: "8", height: "7", weight: expect.stringMatching(/^0\.13\d$/) });
    // Asked once for the same parcel and the same two postcodes.
    const n = asked.length;
    await options(v, q.id);
    expect(asked).toHaveLength(n);
  });

  it("disappear when the service is down, and what was chosen is not swapped for something else at the till", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v);
    await updateQuote(v, q.id, { shippingRateId: "auspost:AUS_PARCEL_EXPRESS" });
    const chosen = await getQuote(v, q.id);
    expect(chosen).toMatchObject({ status: "priced", shippingRateId: "auspost:AUS_PARCEL_EXPRESS", price: { shippingCents: 1465, shippingLabel: "Australia Post Express Post" }, timing: { transitSource: "auspost" } });
    // The street address turns out to be in the next suburb, and at that moment nobody answers.
    postDown = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const pay = (agreedTotalCents: number) => checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: { ...home, suburb: "Coburg", postcode: "3058" }, agreedTotalCents });
    await expect(pay(chosen.price!.totalCents)).rejects.toThrow(/total has changed/);
    expect([...stripe.sessions.values()].filter((s) => s.status === "open")).toEqual([]);
    const now = await getQuote(v, q.id);
    expect(now.price!.shippingLabel).not.toMatch(/Australia Post/);
    expect((await options(v, q.id)).flat().join()).not.toMatch(/Australia Post/);
    vi.restoreAllMocks();
  });

  it("are missed by nobody but staff when they stop, so staff are told why", async () => {
    expect(await auspostTrouble()).toBeNull();
    postDown = true;
    expect(await auspostTrouble()).toBe("Australia Post returned 503");
    postDown = false;
    configure({ ...KEYS, AUSPOST_API_KEY: "a wrong key" });
    expect(await auspostTrouble()).toBe("Australia Post returned 403");
  });
});
