import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as admin from "@/server/admin/service";
import { workload, takings } from "@/server/admin/queries";
import { auth, attachPastWork } from "@/server/auth";
import { addKey, parseKeys } from "@/server/auth/cookies";
import { db, schema } from "@/server/db";
import { enqueue } from "@/server/jobs/queue";
import { limit } from "@/server/limits";
import { whySuspended } from "@/server/orders/maker-view";
import { isSaved, setSaved } from "@/server/saved";
import { track } from "@/server/track";
import { bought, openShop, order } from "./shop";
import { drain, maker, user, visitor } from "./world";

const stripe = openShop();
const as = (u: { id: string; role: "member" | "support" | "admin" }) => ({ id: u.id, role: u.role });

describe("staff permissions", () => {
  it("lets support help people but not move money, change roles or suspend anyone", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const support = as(await user("Sue Support", "support")), member = as(await user("Mel Member")), boss = as(await user("Ada Admin", "admin"));
    const { o } = await bought(stripe);
    await expect(admin.refundOrder(support, o.id, 500, "Goodwill refund")).rejects.toThrow(/administrator/);
    await expect(admin.setRole(support, member.id, "admin")).rejects.toThrow(/administrator/);
    await expect(admin.setSuspended(support, "maker", m.id, true, "Bad behaviour")).rejects.toThrow(/administrator/);
    for (const f of [() => admin.reviewPrinter(member, m.printerId, { approve: true, note: "" }), () => admin.moderateReview(member, m.id, true, "because"), () => admin.lookAgain(member, o.id), () => admin.setSource(member, "nasa", true)]) await expect(f()).rejects.toThrow(/could not find|administrator/);
    await expect(admin.setRole(boss, boss.id, "member")).rejects.toThrow(/your own role/);
    await admin.refundOrder(boss, o.id, o.totalCents, "Goodwill refund");
    await drain();
    expect((await db.select().from(schema.refunds))[0]).toMatchObject({ status: "succeeded", amountCents: o.totalCents });
    expect((await db.select().from(schema.auditLog)).map((a) => a.action)).toEqual(["order.refunded"]);
    expect(Number((await takings(7)).refunded)).toBe(o.totalCents);
  });

  it("says first of all that the worker has stopped, because no email can", async () => {
    await maker("Coburg Prints", "coburg vic");
    await db.update(schema.makers).set({ status: "pending_review" });
    await db.update(schema.jobs).set({ status: "done", finishedAt: new Date() });
    const waiting = async () => (await workload()).filter((w) => w.n).map((w) => [w.kind, w.n, w.hours]);
    expect(await waiting()).toEqual([["makers", 1, 0]]);
    await enqueue(db, "email.send", { emailId: "a" }, { runAt: new Date(Date.now() - 5 * 3_600_000) });
    expect(await waiting()).toEqual([["worker", 1, 5], ["makers", 1, 0]]);
  });

  it("checks new makers and printers, and suspending one hands their offers back", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const boss = as(await user("Ada Admin", "admin"));
    await db.update(schema.makers).set({ status: "pending_review" });
    await db.update(schema.printers).set({ verification: "pending" });
    const waiting = async () => (await workload()).filter((w) => w.n).map((w) => [w.kind, w.n]);
    expect(await waiting()).toEqual([["makers", 1]]); // their printers are checked on the same page
    await expect(admin.reviewProvider(boss, "maker", m.id, { approve: false, note: "" })).rejects.toThrow(/Say why/);
    await admin.reviewProvider(boss, "maker", m.id, { approve: true, note: "" });
    expect(await waiting()).toEqual([["printers", 1]]);
    await admin.reviewPrinter(boss, m.printerId, { approve: true, note: "" });
    await expect(admin.reviewPrinter(boss, m.printerId, { approve: true, note: "" })).rejects.toThrow(/already/);
    await bought(stripe);
    await expect(admin.setSuspended(boss, "maker", m.id, true, "")).rejects.toThrow(/Say why/);
    await admin.setSuspended(boss, "maker", m.id, true, "Three prints arrived broken in one week.");
    await drain();
    expect((await order()).status).toBe("waitlisted");

    // They are told why, by email and on their own page.
    const [{ userId }] = await db.select({ userId: schema.makers.userId }).from(schema.makers);
    expect(await whySuspended(userId!, "maker")).toBe("Three prints arrived broken in one week.");
    const told = async () => (await db.select().from(schema.emails).where(eq(schema.emails.kind, "provider-reviewed"))).filter((e) => /suspended/.test(e.subject));
    expect(await told()).toEqual([expect.objectContaining({ subject: "Your workshop is suspended", textBody: expect.stringContaining("Three prints arrived broken in one week.") })]);
    await admin.setSuspended(boss, "maker", m.id, false, "Thank you for the new photos.");
    expect((await told()).map((e) => e.subject).sort()).toEqual(["You are no longer suspended", "Your workshop is suspended"]);
    expect(await waiting()).toContainEqual(["makers", 1]); // checked once more before customers find them
  });

  it("will not switch on a source whose terms forbid imports", async () => {
    const boss = as(await user("Ada Admin", "admin"));
    await expect(admin.setSource(boss, "makerworld", true)).rejects.toThrow(/does not allow/);
  });

  it("does not pretend a held email can be sent without Resend", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought(stripe);
    const [m] = await db.select().from(schema.emails);
    await expect(admin.sendHeldEmail(as(await user("Ada Admin", "admin")), m.id)).rejects.toThrow(/not connected/);
  });
});

describe("accounts", () => {
  const body = { name: "Sam Nguyen", email: "sam@example.test", password: "correct horse battery" };
  const token = async (kind: string) => {
    const [m] = (await db.select().from(schema.emails).where(eq(schema.emails.kind, kind))).slice(-1);
    return decodeURIComponent(/token=([^"\s]+)/.exec(m.textBody)![1]);
  };

  it("signs up, confirms the address, and only then shows orders made with it as a guest", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe); // a guest order by sam@example.test from another browser
    const { user: u } = await auth().api.signUpEmail({ body });
    expect(u.email).toBe(body.email);
    expect((await order()).userId).toBeNull();
    await auth().api.verifyEmail({ query: { token: await token("verify-email") } });
    expect(await order()).toMatchObject({ id: o.id, userId: u.id });
    expect((await db.select().from(schema.users))[0].role ?? "").toBeTruthy();
  });

  it("ignores a self-chosen role, and refuses a short password or a wrong one", async () => {
    await expect(auth().api.signUpEmail({ body: { ...body, password: "short" } })).rejects.toThrow();
    await auth().api.signUpEmail({ body: { ...body, role: "admin" } as never });
    expect((await db.select().from(schema.users))[0].role).toBe("member");
    await expect(auth().api.signInEmail({ body: { email: body.email, password: "not the password" } })).rejects.toThrow();
    expect((await auth().api.signInEmail({ body: { email: body.email, password: body.password } })).user.email).toBe(body.email);
  });

  it("resets a password once, and signs out everywhere else", async () => {
    await auth().api.signUpEmail({ body });
    expect(await db.select().from(schema.sessions)).toHaveLength(1);
    await auth().api.requestPasswordReset({ body: { email: body.email } });
    const t = await token("reset-password");
    await auth().api.resetPassword({ body: { newPassword: "a brand new password", token: t } });
    expect(await db.select().from(schema.sessions)).toHaveLength(0);
    await expect(auth().api.resetPassword({ body: { newPassword: "another password again", token: t } })).rejects.toThrow();
    // Asking about an address with no account looks the same and sends nothing.
    const before = (await db.select().from(schema.emails)).length;
    await auth().api.requestPasswordReset({ body: { email: "nobody@example.test" } });
    expect((await db.select().from(schema.emails)).length).toBe(before);
  });

  it("never attaches somebody else's orders", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought(stripe);
    const u = await user("Other Person");
    await attachPastWork(u.id, u.email);
    expect((await order()).userId).toBeNull();
  });
});

describe("small things", () => {
  it("limits repeated attempts across servers", async () => {
    for (let i = 0; i < 3; i++) await limit("t", 3, 60);
    await expect(limit("t", 3, 60)).rejects.toThrow(/lot of tries/);
    await limit("other", 3, 60);
  });
  it("saves and unsaves, and records steps without personal data", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), u = await user("Sam");
    const me = { userId: u.id, visitorId: null }, it = { kind: "printer", id: m.printerId } as const;
    for (const on of [true, false]) { await setSaved(me, it, on); expect(await isSaved(me, it)).toBe(on); }
    await track(visitor().visitorId, "landing", "none");
    expect(Object.keys((await db.select().from(schema.funnelEvents))[0]).sort()).toEqual(["createdAt", "event", "id", "journey", "quoteId", "visitorId"]);
  });
  it("keeps order links in a cookie that ignores anything malformed", () => {
    const t = "a".repeat(32);
    const raw = addKey(addKey(undefined, "P-7K3M9Q4T", t), "R-ABCDEFGH", t);
    expect(parseKeys(raw)).toEqual({ "P-7K3M9Q4T": t, "R-ABCDEFGH": t });
    expect(parseKeys("__proto__.x~<script>.y~P-1")).toEqual({});
  });
});
