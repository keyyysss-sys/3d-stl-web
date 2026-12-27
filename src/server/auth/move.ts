import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gt, like, or, sql } from "drizzle-orm";
import { BRAND } from "../../config";
import { db, schema, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import { attachPastWork } from ".";

/**
 * Moving an account to another email. A link goes to the new address, and nothing changes until somebody presses the
 * button behind it. So a typing mistake locks nobody out, and an account cannot move to a mailbox its owner cannot read.
 */
const { users: U, verifications: V, accounts: A } = schema;
type User = typeof U.$inferSelect;
const DAYS = 3;
/** What the staff log says about an old address that its owner never confirmed. It may belong to a stranger. */
export const NOT_PROVEN = "They never confirmed it";
/** One address can be waiting for each account. Asking again replaces it. */
export const waitingUnder = (userId: string) => `move-email:${userId}`;

/** Signs the password too. Whoever got into an account and asked for a move cannot finish it once the owner has set a new one. */
async function sign(conn: Conn, u: User, to: string, until: number): Promise<string> {
  const [a] = await conn.select({ password: A.password }).from(A).where(and(eq(A.userId, u.id), eq(A.providerId, "credential")));
  return createHmac("sha256", env().AUTH_SECRET).update(["move-email", u.id, u.email, to, until, a?.password].join("\n")).digest("base64url").slice(0, 32);
}

async function mustBeFree(conn: Conn, email: string) {
  const [taken] = await conn.select({ id: U.id }).from(U).where(eq(U.email, email));
  if (taken) throw new Refused("There is already an account with that email. Sign in with that one instead.", 409);
}

/** The address an account is waiting to move to, while the link still works. */
export async function movingTo(userId: string): Promise<string | null> {
  const [v] = await db.select({ to: V.value }).from(V).where(and(eq(V.identifier, waitingUnder(userId)), gt(V.expiresAt, new Date())));
  return v?.to ?? null;
}

/** Writes to the new address. Whoever typed it may not own it, so the message says nothing about whose account it is. */
export async function askToMove(userId: string, address: string): Promise<void> {
  const to = address.trim().toLowerCase(), until = Math.floor(Date.now() / 1000) + DAYS * 86_400;
  await db.transaction(async (tx) => {
    const [u] = await tx.select().from(U).where(eq(U.id, userId)).for("update");
    if (!u) throw new Refused("There is no such account.", 404);
    if (u.email === to) throw new Refused("That is already your email.");
    await mustBeFree(tx, to);
    await tx.delete(V).where(eq(V.identifier, waitingUnder(u.id)));
    await tx.insert(V).values({ identifier: waitingUnder(u.id), value: to, expiresAt: new Date(until * 1000) });
    const token = `${u.id}.${until}.${await sign(tx, u, to, until)}`;
    await sendEmail(tx, {
      kind: "move-email", to, dedupeKey: `move-email:${token}`, subject: "Confirm your new email",
      body: [`Somebody with an account on ${BRAND.name} wants to use this address for it. If that is you, open the link, sign in with the email you have used until now, and press the button. It works for ${DAYS} days.`, "If it is not you, ignore this message. Nothing changes."],
      action: { label: "Use this email", url: `${env().APP_URL}/verify/new-email?token=${encodeURIComponent(token)}` },
    });
  });
}

/** Whose link it is and where they are going, if it is genuine, in time and not used yet. */
async function open(conn: Conn, token: string, lock = false): Promise<{ u: User; to: string } | null> {
  const [, id, until, mac] = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(\d{10})\.([\w-]{32})$/.exec(token) ?? [];
  if (!id || Number(until) * 1000 < Date.now()) return null;
  const find = conn.select().from(U).where(eq(U.id, id));
  const [u] = lock ? await find.for("update") : await find;
  const [v] = u ? await conn.select({ to: V.value }).from(V).where(eq(V.identifier, waitingUnder(u.id))) : [];
  if (!v) return null;
  const a = Buffer.from(await sign(conn, u, v.to, Number(until))), b = Buffer.from(mac);
  return a.length === b.length && timingSafeEqual(a, b) ? { u, to: v.to } : null;
}

/** For the page behind the link. Changes nothing, because mail scanners open links as well. */
export async function readMoveLink(token: string): Promise<{ to: string; userId: string } | null> {
  const link = await open(db, token);
  return link && { to: link.to, userId: link.u.id };
}

/**
 * `userId` is who is signed in. Without that, somebody could ask to move their own account to a stranger's address and
 * wait for the stranger to press the button: whatever the stranger had bought as a guest would then be in that account.
 */
export async function moveAccount(token: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const link = await open(tx, token, true);
    if (link?.u.id !== userId) throw new Refused("This link no longer works. Ask for a new one from your settings.", 410);
    const { u, to } = link, { orders, designRequests, checkouts, quotes } = schema;
    await mustBeFree(tx, to);
    await tx.update(U).set({ email: to }).where(eq(U.id, u.id));
    // A link to choose a new password that is still lying in the old mailbox stops working too.
    await tx.delete(V).where(or(eq(V.identifier, waitingUnder(u.id)), and(like(V.identifier, "reset-password:%"), eq(V.value, u.id))));
    // The next message about something under way goes where they read it.
    for (const t of [orders, designRequests, checkouts] as const) await tx.update(t).set({ email: to }).where(and(eq(t.userId, u.id), sql`lower(${t.email}) = ${u.email}`));
    await tx.update(quotes).set({ askEmail: to }).where(and(eq(quotes.userId, u.id), sql`lower(${quotes.askEmail}) = ${u.email}`));
    // They have just shown that they can read it, so it counts as confirmed.
    await attachPastWork(u.id, to, tx);
    // Staff can look somebody up by an address they no longer use through this.
    await tx.insert(schema.auditLog).values({ actorUserId: u.id, action: "user.email", target: u.email, detail: u.emailVerified ? "" : NOT_PROVEN });
    await notify(tx, u.id, { title: "Your email has changed", body: `You sign in with ${to} from now on.`, href: "/account/settings" });
    // Nobody ever showed that an address they had not confirmed was theirs, so it may be a stranger's.
    if (u.emailVerified) await sendEmail(tx, {
      kind: "email-moved", to: u.email, dedupeKey: `email-moved:${token}`, subject: "Your account has a new email",
      body: [`Your account on ${BRAND.name} now uses a different email. You sign in with that one, and messages about your orders go there.`, "If you did not do this, answer this message straight away, and we help you get your account back."],
    });
  });
}
