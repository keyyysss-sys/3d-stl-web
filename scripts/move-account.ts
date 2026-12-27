/**
 * Moves somebody's account to another email when they cannot do it themselves, because they can neither sign in nor
 * read the old mailbox. It writes a link to the new address, and nothing changes until they press the button behind it.
 * People who can sign in do this on their settings page.
 *
 *   npm run move-account -- old@example.com new@example.com
 *
 * Make sure first that you are talking to the owner. Whoever holds the email holds the account.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { askToMove } from "../src/server/auth/move";
import { closeDb, db, schema } from "../src/server/db";
import { emailLive } from "../src/server/email/outbox";
import { Refused } from "../src/server/errors";

const [from, to] = process.argv.slice(2).map((a) => a.trim().toLowerCase());
const stop = (why: string) => {
  console.error(why);
  process.exitCode = 1;
};
if (!from || !z.email().safeParse(to).success) stop("Say from where to where: npm run move-account -- old@example.com new@example.com");
else {
  const [person] = await db.select().from(schema.users).where(eq(schema.users.email, from));
  if (!person) stop("Nobody has an account with that email address.");
  else
    try {
      await askToMove(person.id, to);
      await db.insert(schema.auditLog).values({ action: "user.email-link", target: from, detail: "From the command line" });
      console.log(emailLive() ? `We wrote to ${to}. Their account moves there once they press the button in that message.` : `Written for ${to}, but this site does not send email yet. Open the message under Email and system in the staff pages, and pass its link on.`);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      stop(e.message);
    }
}
await closeDb();
