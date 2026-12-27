import "server-only";
import { emailLive } from "./email/outbox";
import { env } from "./env";
import type { anybody } from "./public";

/**
 * What has to be said above every page: when the people, the payments or the emails promised on screen are not real, and when there is
 * nobody to print anything. Only the words, because the strip and the room held for it (`/frame.css`) must have the same ones.
 */
export function notices(there: Awaited<ReturnType<typeof anybody>>) {
  const e = env(), says = [e.SHOW_DEMO === "true" && "the makers and designers marked Demo are made up", e.PAYMENTS === "simulated" && "no payment is real", e.PAYMENTS === "off" && "nothing can be ordered yet", !emailLive() && "no email is sent"].filter((x) => x !== false);
  return {
    // A real site may let makers and designers in before it can take money. That is no test.
    test: !says.length ? null : e.SHOW_DEMO !== "true" && e.PAYMENTS === "off" && emailLive() ? "You cannot order here yet. Makers and designers can already join." : `Test site: ${new Intl.ListFormat("en-AU").format(says)}.`,
    there: there === "open" ? null : { say: `${there === "empty" ? "We are just getting started, and nobody is taking print orders yet." : "Nobody is taking print orders right now."} Got a printer?`, join: there === "empty" ? "Be the first" : "Join in" },
  };
}
