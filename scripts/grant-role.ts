/**
 * Makes someone staff from the command line. Needed once, for the first administrator. After that,
 * administrators do it on the site under People.
 *
 *   npm run staff -- person@example.com admin|support|member [--confirmed]
 *
 * They need an account with a confirmed email address. Before email is connected nobody can confirm one, so
 * --confirmed says you know the address is theirs.
 */
import { eq } from "drizzle-orm";
import { closeDb, db, schema } from "../src/server/db";

const args = process.argv.slice(2), vouched = args.includes("--confirmed"), [email, role] = args.filter((a) => !a.startsWith("--")), roles = schema.userRole.enumValues;
const stop = async (why: string) => {
  console.error(why);
  await closeDb();
  process.exit(1);
};
const given = roles.find((r) => r === role);
if (!email || !given) await stop(`Say who and what: npm run staff -- person@example.com ${roles.join("|")}`);

const [person] = await db.select().from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
if (!person) await stop("Nobody has an account with that email address. Ask them to sign up on the site first.");
if (!person.emailVerified && !vouched) await stop("They have not confirmed that email address yet, so we cannot be sure it is theirs. If you are, add --confirmed.");

await db.transaction(async (tx) => {
  await tx.update(schema.users).set({ role: given, emailVerified: true }).where(eq(schema.users.id, person.id));
  // A changed role should not wait for an old session to run out.
  await tx.delete(schema.sessions).where(eq(schema.sessions.userId, person.id));
  await tx.insert(schema.auditLog).values({ action: "user.role", target: person.email, detail: `${given}, from the command line` });
});
console.log(`Done. Their role is now ${given}, from the next time they sign in.`);
await closeDb();
