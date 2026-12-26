/**
 * Closes somebody's account when they ask, the way the privacy page describes. Works for a guest's email
 * address too. Says what it would do, and does it only with --yes. It cannot be undone.
 *
 *   npm run close-account -- person@example.com [--yes]
 */
import { closeAccount } from "../src/server/close-account";
import { closeDb } from "../src/server/db";

const args = process.argv.slice(2), go = args.includes("--yes"), email = args.find((a) => a.includes("@"));
if (!email) {
  console.error("Say whose: npm run close-account -- person@example.com");
  process.exitCode = 1;
} else {
  const { stops, did } = await closeAccount(email, go);
  if (stops.length) {
    console.error(`Not yet:\n${stops.map((s) => `  - ${s}`).join("\n")}`);
    process.exitCode = 1;
  } else if (!did.length) console.log("We hold nothing under that email address.");
  else {
    console.log(`${go ? "Done" : "This would"}:\n${did.map((s) => `  - ${s}`).join("\n")}`);
    console.log(go ? "\nStripe and Resend keep their own records. Ask them if the person wants those gone too." : "\nNothing has changed. Add --yes to do it. It cannot be undone.");
  }
}
await closeDb();
