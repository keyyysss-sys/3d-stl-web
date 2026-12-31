"use server";

import { APIError } from "better-auth/api";
import { refresh, updateTag } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ownPage } from "@/lib/own-page";
import { attempt, f, read, type State } from "@/server/action";
import { auth } from "@/server/auth";
import { confirmAddress } from "@/server/auth/confirm";
import { easyToGuess } from "@/server/auth/password";
import { askToMove, moveAccount } from "@/server/auth/move";
import { KEYS_COOKIE, PLACE_COOKIE, VISITOR_COOKIE } from "@/server/auth/cookies";
import { clientIp, requireUser } from "@/server/auth/viewer";
import { closeAccount } from "@/server/close-account";
import { db, schema } from "@/server/db";
import { emailLive } from "@/server/email/outbox";
import { Refused } from "@/server/errors";
import { claimVisitorWork } from "@/server/files/service";
import { limit } from "@/server/limits";
import { eq } from "drizzle-orm";

const MIN = 10;
const password = (what = "a password") => z.preprocess((v) => v ?? "", z.string().min(MIN, `Use ${what} of at least ${MIN} characters.`).max(128, "That password is too long."));
/** Said after everything else is right, because it needs the email as well. */
function mustBeHardToGuess(password: string, email?: string): void {
  if (easyToGuess(password, email)) throw new Refused("That password is one of the first that bots try. Three or four words that do not belong together work well.");
}
/** What this browser did before signing in now belongs to the account. */
async function keepWork(userId: string) {
  const visitor = (await cookies()).get(VISITOR_COOKIE)?.value;
  if (visitor) await claimVisitorWork(db, visitor, userId);
}

export async function signUp(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { name: f.name("your name", 80), email: f.email(), password: password() });
    mustBeHardToGuess(i.password, i.email);
    await limit(`signup:${await clientIp()}`, 200, 3600);
    try {
      const r = await auth().api.signUpEmail({ body: i, headers: await headers() });
      await keepWork(r.user.id);
    } catch (e) {
      if (e instanceof APIError && e.status === "UNPROCESSABLE_ENTITY") throw new Refused("There is already an account with that email. Sign in instead, or reset your password if you have forgotten it.");
      throw e;
    }
    redirect(ownPage(form.get("next")));
  });
}

export async function signIn(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { email: f.email(), password: f.secret() });
    const from = await clientIp();
    await limit(`signin:${from}`, 300, 900);
    // Few tries from one place. The limit for the account as a whole is far higher, or anybody could keep its owner out by getting the password wrong ten times.
    await limit(`signin:${i.email} ${from}`, 10, 900);
    await limit(`signin:${i.email}`, 200, 900, "Too many people have tried this account in a short time. Wait a few minutes, or choose a new password with “Forgot your password?”.");
    try {
      const r = await auth().api.signInEmail({ body: i, headers: await headers() });
      await keepWork(r.user.id);
    } catch (e) {
      if (e instanceof APIError) throw new Refused("That email and password do not match an account.");
      throw e;
    }
    redirect(ownPage(form.get("next")));
  });
}

export async function signOut(): Promise<never> {
  await auth().api.signOut({ headers: await headers() }).catch(() => {});
  // The next person at this computer should not inherit the bag or the private order links.
  const jar = await cookies();
  jar.delete(VISITOR_COOKIE);
  jar.delete(KEYS_COOKIE);
  redirect("/");
}

/** Somebody without an account is done with a computer that is not theirs. */
export async function forgetBrowser(): Promise<State> {
  return attempt(async () => {
    const jar = await cookies();
    for (const c of [VISITOR_COOKIE, KEYS_COOKIE, PLACE_COOKIE]) jar.delete(c);
    redirect("/");
  });
}

export async function askReset(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { email } = read(form, { email: f.email() });
    await limit(`forgot:${await clientIp()}`, 100, 3600);
    await limit(`forgot:${email}`, 4, 3600);
    await auth().api.requestPasswordReset({ body: { email } });
    return emailLive() ? "If there is an account with that email, a link to choose a new password is on its way. It works for one hour." : "If there is an account with that email, we have written it a link. This test site does not send email, so ask someone with staff access to open it for you.";
  });
}

export async function resetPassword(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { token: f.text("the link from your email", 200), password: password("a new password") });
    mustBeHardToGuess(i.password);
    await limit(`reset:${await clientIp()}`, 100, 3600);
    try {
      await auth().api.resetPassword({ body: { newPassword: i.password, token: i.token } });
    } catch (e) {
      if (e instanceof APIError) throw new Refused("This link has expired or was already used. Ask for a new one.");
      throw e;
    }
    redirect("/sign-in?reset=1");
  });
}

export async function resendConfirmation(): Promise<State> {
  return attempt(async () => {
    const { user } = await requireUser("/account");
    if (user.emailVerified) return "Your email is already confirmed.";
    await limit(`verify:${user.id}`, 4, 3600);
    await auth().api.sendVerificationEmail({ body: { email: user.email } });
    return emailLive() ? "A new confirmation email is on its way." : "Written, but this test site does not send email. Someone with staff access can open it for you.";
  });
}

export async function confirmEmail(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { token } = read(form, { token: f.text("the link from your email", 2000) });
    await limit(`confirm:${await clientIp()}`, 500, 3600);
    const { user } = await requireUser(`/verify?token=${encodeURIComponent(token)}`);
    await confirmAddress(user, token);
    redirect("/account?confirmed=1");
  });
}

export async function changePassword(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { user } = await requireUser("/account/settings");
    const i = read(form, { current: f.secret("your current password"), password: password("a new password") });
    mustBeHardToGuess(i.password, user.email);
    await limit(`password:${user.id}`, 6, 3600);
    try {
      await auth().api.changePassword({ body: { currentPassword: i.current, newPassword: i.password, revokeOtherSessions: true }, headers: await headers() });
    } catch (e) {
      if (e instanceof APIError) throw new Refused("Your current password is not right.");
      throw e;
    }
    return "Password changed. Other devices have been signed out.";
  });
}

/** Whoever sits at a computer somebody else left signed in must not get further than this. */
async function mustKnowPassword(userId: string, current: string): Promise<void> {
  await limit(`password:${userId}`, 6, 3600);
  try {
    await auth().api.verifyPassword({ body: { password: current }, headers: await headers() });
  } catch (e) {
    if (e instanceof APIError) throw new Refused("That password is not right.");
    throw e;
  }
}

/** Asks for the password again, because whoever holds the email holds the account. */
export async function changeEmail(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { user } = await requireUser("/account/settings");
    const i = read(form, { email: f.email(), current: f.secret() });
    await mustKnowPassword(user.id, i.current);
    await askToMove(user.id, i.email);
    return emailLive() ? `We sent a link to ${i.email}. Open it and press the button there, and you are done.` : "Written, but this test site does not send email. Someone with staff access can open it for you.";
  });
}

/** The link proves they can read the new address, and being signed in proves it is their account that moves there. */
export async function takeNewEmail(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { token } = read(form, { token: f.text("the link from your email", 200) });
    await limit(`confirm:${await clientIp()}`, 500, 3600);
    const { userId } = await requireUser(`/verify/new-email?token=${encodeURIComponent(token)}`);
    await moveAccount(token, userId);
    redirect("/account/settings?moved=1");
  });
}

export async function saveName(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { user } = await requireUser("/account/settings");
    const { name } = read(form, { name: f.name("your name", 80) });
    await db.update(schema.users).set({ name }).where(eq(schema.users.id, user.id));
    refresh();
    return "Saved.";
  });
}

/** The delete button. What goes and what has to stay is in closeAccount, and on the privacy page. */
export async function deleteAccount(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { user } = await requireUser("/account/settings");
    const i = read(form, { current: f.secret() });
    await mustKnowPassword(user.id, i.current);
    const { stops } = await closeAccount(user.email, true, "owner");
    if (stops.length) throw new Refused(`Not yet. ${stops.join(" ")} You can delete your account once that is done.`, 409);
    for (const t of ["designs", "makers", "designers"]) updateTag(t);
    // The session is gone already. This takes its cookie out of the browser, with everything else we put there.
    await auth().api.signOut({ headers: await headers() }).catch(() => {});
    const jar = await cookies();
    for (const c of [VISITOR_COOKIE, KEYS_COOKIE, PLACE_COOKIE]) jar.delete(c);
    redirect("/sign-in?deleted=1");
  });
}
