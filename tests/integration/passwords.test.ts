import { hashPassword as scrypt } from "better-auth/crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/server/auth";
import { askToMove, moveAccount } from "@/server/auth/move";
import { hash, renew, verify } from "@/server/auth/password";
import { closeDb, db, schema } from "@/server/db";
import { wipe } from "./world";

const { accounts: A, emails: E, sessions: S } = schema;
const EMAIL = "sam@example.test", FIRST = "correct horse battery", SECOND = "a brand new password";
/** Says how a password is stored without showing it, so a failing test prints nothing either. */
const form = (h: string) => /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/.test(h) ? "Argon2id" : /^[\da-f]{32}:[\da-f]{128}$/.test(h) ? "scrypt" : "neither";
afterAll(closeDb);
beforeEach(wipe);
afterEach(() => { vi.restoreAllMocks(); });

const mine = (userId: string) => and(eq(A.userId, userId), eq(A.providerId, "credential"));
const stored = async (userId: string) => (await db.select({ password: A.password }).from(A).where(mine(userId)))[0].password!;
const store = (userId: string, password: string) => db.update(A).set({ password }).where(mine(userId));
const token = async (kind: string) => decodeURIComponent(/token=(\S+)/.exec((await db.select().from(E).where(eq(E.kind, kind)))[0].textBody)![1]);
const signIn = (password: string, email = EMAIL) => auth().api.signInEmail({ body: { email, password }, returnHeaders: true });
/** What their browser sends from now on. */
const browser = (r: { headers: Headers }) => new Headers({ cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
const signedIn = async (headers: Headers) => (await auth().api.getSession({ headers }))?.user.id ?? null;

/** Somebody who signed up on the site, and the browser they did it in. */
async function signedUp() {
  const r = await auth().api.signUpEmail({ body: { name: "Sam Nguyen", email: EMAIL, password: FIRST }, returnHeaders: true });
  return { id: r.response.user.id, headers: browser(r) };
}
/** The same, from before Argon2id. */
async function older() {
  const u = await signedUp();
  await store(u.id, await scrypt(FIRST));
  return u;
}

describe("how passwords are stored", () => {
  it("uses Argon2id for a new account, a changed password and a forgotten one", async () => {
    const u = await signedUp(), first = await stored(u.id);
    expect(form(first)).toBe("Argon2id");

    const changed = await auth().api.changePassword({ body: { currentPassword: FIRST, newPassword: SECOND, revokeOtherSessions: true }, headers: u.headers, returnHeaders: true });
    const second = await stored(u.id);
    expect(form(second)).toBe("Argon2id");
    expect(await verify({ hash: second, password: SECOND })).toBe(true);
    // The browser it was changed in stays signed in, and the others do not.
    expect([await signedIn(browser(changed)), await signedIn(u.headers)]).toEqual([u.id, null]);
    await expect(signIn(FIRST)).rejects.toThrow(/Invalid email or password/);

    await auth().api.requestPasswordReset({ body: { email: EMAIL } });
    await auth().api.resetPassword({ body: { newPassword: "third time lucky", token: await token("reset-password") } });
    const third = await stored(u.id);
    expect(form(third)).toBe("Argon2id");
    expect(new Set([first, second, third]).size).toBe(3);
    expect((await signIn("third time lucky")).response.user.id).toBe(u.id);
  });

  it("lets an older password in, replaces how it is stored once, and signs nobody out", async () => {
    const u = await older(), before = await stored(u.id);
    expect(form(before)).toBe("scrypt");
    await expect(signIn("not my password")).rejects.toThrow(/Invalid email or password/);
    expect((await stored(u.id)) === before).toBe(true);

    const other = browser(await signIn(FIRST)), after = await stored(u.id);
    expect(form(after)).toBe("Argon2id");
    expect([await signedIn(u.headers), await signedIn(other)]).toEqual([u.id, u.id]);
    // From then on it is left alone.
    await signIn(FIRST);
    expect((await stored(u.id)) === after).toBe(true);
    await expect(signIn("not my password")).rejects.toThrow(/Invalid email or password/);
  });

  it("copes with the same person signing in several times at once", async () => {
    const u = await older();
    const all = await Promise.all(Array.from({ length: 6 }, () => signIn(FIRST)));
    expect(new Set(all.map((r) => r.response.user.id))).toEqual(new Set([u.id]));
    expect(form(await stored(u.id))).toBe("Argon2id");
    for (const r of all) expect(await signedIn(browser(r))).toBe(u.id);
    expect((await signIn(FIRST)).response.user.id).toBe(u.id);
  });

  it("never puts an old password back over a new one", async () => {
    const u = await older();
    // The new one arrives after we have read the old one, and before we write.
    const next = await hash(SECOND);
    let late: Promise<void> | undefined;
    await db.transaction(async (tx) => {
      await tx.update(A).set({ password: next }).where(mine(u.id));
      late = renew(u.id, FIRST);
      await vi.waitFor(async () => expect((await db.execute(sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)).rowCount).toBe(1), { timeout: 5000 });
    });
    await late;
    expect((await stored(u.id)) === next).toBe(true);
    // Nor when a server still running the version before this one stored it.
    const theirs = await scrypt(SECOND);
    await store(u.id, theirs);
    await renew(u.id, FIRST);
    expect((await stored(u.id)) === theirs).toBe(true);
  });

  it("does not lose a sign-in when the new form cannot be written", async () => {
    const u = await older(), said = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(sql`alter table accounts add constraint only_old check (password not like '$argon2id$%') not valid`);
    try {
      expect(await signedIn(browser(await signIn(FIRST)))).toBe(u.id);
      expect(said).toHaveBeenCalledOnce();
      expect(String(said.mock.calls[0][0])).not.toMatch(/argon2id|[\da-f]{32}:/);
    } finally {
      await db.execute(sql`alter table accounts drop constraint only_old`);
    }
  });

  it("treats a damaged entry as a wrong password", async () => {
    const u = await signedUp(), said = vi.spyOn(console, "error").mockImplementation(() => {});
    // Cut off after 59 characters, because one in 16 cut off after 60 can be read, and is then a wrong password like any other.
    for (const bad of ["nonsense", ":", "$argon2id$", (await stored(u.id)).slice(0, 59)]) {
      await store(u.id, bad);
      await expect(signIn(FIRST), bad).rejects.toThrow(/Invalid email or password/);
      expect((await stored(u.id)) === bad).toBe(true);
    }
    expect(said).toHaveBeenCalledTimes(4);
  });

  it("does the same work for an address nobody has", async () => {
    await signedUp();
    const { password } = await auth().$context, made = vi.spyOn(password, "hash");
    await expect(signIn(FIRST, "nobody@example.test")).rejects.toThrow(/Invalid email or password/);
    expect(made).toHaveBeenCalledOnce();
    expect(form(await made.mock.results[0].value)).toBe("Argon2id");
  });

  it("keeps the link to a new email working when they sign in again before opening it", async () => {
    const u = await older();
    // The settings page asks for the password before it writes the link.
    await auth().api.verifyPassword({ body: { password: FIRST }, headers: u.headers });
    expect(form(await stored(u.id))).toBe("Argon2id");
    await askToMove(u.id, "sam.nguyen@example.test");
    await signIn(FIRST);
    await moveAccount(await token("move-email"), u.id);
    expect(await db.$count(S, eq(S.userId, u.id))).toBe(2);
  });
});
