import { APIError } from "better-auth/api";
import { auth } from ".";
import { Refused } from "../errors";

/** The address a link is about. Whether the link is genuine is checked when it is used. */
function addressIn(token: string): string | null {
  try {
    const { email } = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { email?: unknown };
    return typeof email === "string" ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Confirms the address of whoever is signed in. Opening the link shows that somebody can read the mailbox. Being signed
 * in shows that the account is theirs. It takes both, because anybody can make an account with somebody else's address
 * and wait for them to press the link: their past orders would then land in a stranger's account.
 */
export async function confirmAddress(user: { email: string }, token: string): Promise<void> {
  const about = addressIn(token);
  if (about && about !== user.email.toLowerCase()) throw new Refused("This link is for another account than the one you are signed in to. Sign out, sign in with the email it was sent to, and open it again.", 403);
  try {
    await auth().api.verifyEmail({ query: { token } });
  } catch (e) {
    if (e instanceof APIError) throw new Refused("This link has expired. Ask for a new one from your account.", 410);
    throw e;
  }
}
