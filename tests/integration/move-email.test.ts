import { desc, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { news } from "@/server/account";
import { findPeople, staffLog, staffPerson } from "@/server/admin/desk";
import { auth } from "@/server/auth";
import { askToMove, moveAccount, movingTo, readMoveLink } from "@/server/auth/move";
import { db, schema } from "@/server/db";
import type { Viewer } from "@/server/files/service";
import { createRequest } from "@/server/requests/service";
import { bought, openShop, priced } from "./shop";
import { drain, maker, user, visitor } from "./world";

const stripe = openShop();
const OLD = "sam@example.test", NEW = "sam.nguyen@example.test", password = "correct horse battery";
afterEach(() => { vi.restoreAllMocks(); });

const sent = (kind: string) => db.select({ to: schema.emails.toEmail, body: schema.emails.textBody }).from(schema.emails).where(eq(schema.emails.kind, kind)).orderBy(desc(schema.emails.createdAt), desc(schema.emails.id));
const token = async (kind = "move-email") => decodeURIComponent(/token=(\S+)/.exec((await sent(kind))[0].body)![1]);
const emailOf = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0].email;

/** Somebody who signed up on the site, so there is a password to check. */
async function signedUp(email = OLD, confirmed = true) {
  const { user: u } = await auth().api.signUpEmail({ body: { name: "Sam Nguyen", email, password } });
  if (confirmed) await auth().api.verifyEmail({ query: { token: await token("verify-email") } });
  return u;
}
const signIn = (email: string) => auth().api.signInEmail({ body: { email, password } });

describe("moving an account to another email", () => {
  it("happens once the new address is proven, and takes what is under way along", async () => {
    await maker("Coburg Prints", "coburg vic");
    const u = await signedUp(), v: Viewer = { ...visitor(), userId: u.id };
    const { o } = await bought(stripe, v);
    const q = await priced(v);
    await db.update(schema.quotes).set({ askEmail: OLD }).where(eq(schema.quotes.id, q.id));
    await createRequest(v, { kind: "repair", specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam", email: OLD, whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [] });

    await askToMove(u.id, " Sam.Nguyen@Example.test ");
    const link = await token();
    expect([await emailOf(u.id), await movingTo(u.id), await readMoveLink(link)]).toEqual([OLD, NEW, { to: NEW, userId: u.id }]);
    // The message goes to the new address only, and does not say whose account it is.
    const [mail] = await sent("move-email");
    expect(mail.to).toBe(NEW);
    expect(mail.body).not.toMatch(/Sam|sam@/);

    // Pressing the button is not enough. It has to be the owner of the account who presses it.
    await expect(moveAccount(link, (await user("A Stranger")).id)).rejects.toThrow(/no longer works/);
    await moveAccount(link, u.id);
    expect([await emailOf(u.id), await movingTo(u.id), await readMoveLink(link)]).toEqual([NEW, null, null]);
    await expect(signIn(OLD)).rejects.toThrow();
    expect((await signIn(NEW)).user.id).toBe(u.id);
    for (const t of [schema.orders, schema.designRequests, schema.checkouts] as const) expect((await db.select({ email: t.email }).from(t)).map((r) => r.email)).toEqual([NEW]);
    expect((await db.select().from(schema.quotes).where(eq(schema.quotes.id, q.id)))[0].askEmail).toBe(NEW);
    expect(o.email).toBe(OLD);

    // The old address hears of it, without being told the new one.
    const [told] = await sent("email-moved");
    expect(told.to).toBe(OLD);
    expect(told.body).not.toContain(NEW);
    expect((await news(u.id))[0]).toMatchObject({ title: "Your email has changed" });
    // Staff still find them by it when somebody writes from there.
    expect((await findPeople({ view: "all", q: OLD, page: 1 })).rows).toMatchObject([{ id: u.id, email: NEW }]);
    expect((await staffPerson(u.id))!.log).toMatchObject([{ action: "user.email", target: OLD }]);
    expect((await staffLog(1)).rows).toEqual([]);
    await expect(moveAccount(link, u.id)).rejects.toThrow(/no longer works/);
  });

  it("also brings orders that were made as a guest with the new address", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought(stripe); // a guest who gave sam@example.test
    const u = await signedUp("typo@example.test", false);
    await askToMove(u.id, OLD);
    await moveAccount(await token(), u.id);
    expect((await db.select().from(schema.orders))[0].userId).toBe(u.id);
    expect((await db.select().from(schema.users).where(eq(schema.users.id, u.id)))[0]).toMatchObject({ email: OLD, emailVerified: true });
    // Nobody ever showed that the mistyped address was theirs, so a stranger hears nothing.
    expect(await sent("email-moved")).toEqual([]);
  });

  it("never lands on an address that has an account", async () => {
    const u = await signedUp(), other = await user("Someone Else");
    await expect(askToMove(u.id, other.email)).rejects.toThrow(/already an account/);
    await expect(askToMove(u.id, OLD)).rejects.toThrow(/already your email/);
    expect(await sent("move-email")).toEqual([]);
    // Somebody signs up with it before the link is opened.
    await askToMove(u.id, NEW);
    const link = await token();
    await signedUp(NEW);
    await expect(moveAccount(link, u.id)).rejects.toThrow(/already an account/);
    expect(await emailOf(u.id)).toBe(OLD);
  });

  it("takes only the link it sent, and only for a while", async () => {
    const u = await signedUp(), other = await signedUp("other@example.test");
    await askToMove(u.id, NEW);
    const link = await token(), [id, until, mac] = link.split(".");
    for (const bad of ["", "nonsense", `${other.id}.${until}.${mac}`, `${id}.${Number(until) + 1}.${mac}`, `${id}.${until}.${"A".repeat(32)}`, `${link}x`]) expect(await readMoveLink(bad)).toBeNull();
    // Asking again for another address replaces the first.
    await askToMove(u.id, "third@example.test");
    expect(await readMoveLink(link)).toBeNull();
    const second = await token();
    expect((await readMoveLink(second))?.to).toBe("third@example.test");
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 4 * 86_400_000);
    await expect(moveAccount(second, u.id)).rejects.toThrow(/no longer works/);
    expect(await emailOf(u.id)).toBe(OLD);
  });

  it("cannot be finished by somebody the owner has locked out", async () => {
    const u = await signedUp();
    await askToMove(u.id, "thief@example.test");
    const link = await token();
    await auth().api.requestPasswordReset({ body: { email: OLD } });
    await auth().api.resetPassword({ body: { newPassword: "a brand new password", token: await token("reset-password") } });
    await expect(moveAccount(link, u.id)).rejects.toThrow(/no longer works/);
    expect(await emailOf(u.id)).toBe(OLD);
  });

  it("leaves no way in through the old mailbox", async () => {
    const u = await signedUp();
    await auth().api.requestPasswordReset({ body: { email: OLD } });
    const reset = await token("reset-password");
    await askToMove(u.id, NEW);
    await moveAccount(await token(), u.id);
    await expect(auth().api.resetPassword({ body: { newPassword: "a brand new password", token: reset } })).rejects.toThrow();
    expect((await signIn(NEW)).user.id).toBe(u.id);
    await drain();
  });
});
