import { createHash } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { BRAND } from "../../config";
import { uuidv7 } from "../../lib/ids";
import { db, schema, type Conn } from "../db";
import { sendEmail } from "../email/outbox";
import { env } from "../env";
import { hash, renew, verify } from "./password";

const short = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 24);

/**
 * Email and password accounts. There is no public auth endpoint: every call goes through a server
 * action or a page of ours, which adds rate limits and keeps the surface small.
 */
function create() {
  const e = env();
  return betterAuth({
    appName: BRAND.name,
    baseURL: e.APP_URL,
    secret: e.AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema: { user: schema.users, session: schema.sessions, account: schema.accounts, verification: schema.verifications } }),
    advanced: { cookiePrefix: "fettle", useSecureCookies: e.APP_URL.startsWith("https://"), database: { generateId: () => uuidv7() } },
    session: { expiresIn: 30 * 86_400, updateAge: 86_400 },
    user: { additionalFields: { role: { type: "string", input: false, defaultValue: "member" } } },
    emailAndPassword: {
      enabled: true,
      password: { hash, verify },
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        await sendEmail(db, { kind: "reset-password", to: user.email, dedupeKey: `reset-password:${short(token)}`, subject: "Choose a new password", body: ["Someone asked to reset the password for this account. If that was you, choose a new one within the next hour.", "If it was not you, ignore this email. Nothing has changed."], action: { label: "Choose a new password", url: `${e.APP_URL}/reset?token=${encodeURIComponent(token)}` } });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: 3 * 86_400,
      sendVerificationEmail: async ({ user, token }) => {
        await sendEmail(db, { kind: "verify-email", to: user.email, dedupeKey: `verify-email:${short(token)}`, subject: "Confirm your email", body: ["Confirm this address so we can attach your past orders to your account and send you updates.", "If you did not make an account here, ignore this email. Without you, nobody can confirm it."], action: { label: "Confirm my email", url: `${e.APP_URL}/verify?token=${encodeURIComponent(token)}` } });
      },
      afterEmailVerification: async (user) => {
        await attachPastWork(user.id, user.email);
        await sendEmail(db, { kind: "welcome", to: user.email, dedupeKey: `welcome:${user.id}`, subject: `Welcome to ${BRAND.name}`, body: ["Your account is ready. Orders and design projects you start will show up in one place, and anything you bought earlier with this email is there too.", "If you own a 3D printer or like to draw things in CAD, you can take on work here as well."], action: { label: "Open your account", url: `${e.APP_URL}/account` } });
      },
    },
    hooks: {
      // The settings page checks the password before it signs a link over what is stored, so the entry has to be renewed there as well.
      after: createAuthMiddleware(async (c) => {
        const who = c.path === "/sign-in/email" ? c.context.newSession : c.path === "/verify-password" ? c.context.session : null;
        if (who) await renew(who.user.id, c.body.password);
      }),
    },
    telemetry: { enabled: false },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof create>;
let cached: Auth | undefined;
export const auth = (): Auth => (cached ??= create());

/** Guest orders are attached only after the address is proven, so nobody can claim them by typing it. */
export async function attachPastWork(userId: string, email: string, conn: Conn = db): Promise<void> {
  const { orders, designRequests, checkouts } = schema;
  for (const t of [orders, designRequests, checkouts] as const) await conn.update(t).set({ userId }).where(and(sql`lower(${t.email}) = lower(${email})`, isNull(t.userId)));
  await conn.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.id, userId));
}
