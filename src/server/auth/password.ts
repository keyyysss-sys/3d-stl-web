import { hash as argon2id, verify as check } from "@node-rs/argon2";
import { verifyPassword as checkScrypt } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { BRAND } from "../../config";
import { describeError } from "../../lib/describe-error";
import { db, schema } from "../db";
import { COMMON } from "./common-passwords";

/** The least OWASP asks of Argon2id: 19 MiB, twice over. A stored hash names its own cost, so raising this locks nobody out. */
const COST = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };
const TODAY = `$argon2id$v=19$m=${COST.memoryCost},t=${COST.timeCost},p=${COST.parallelism}$`;
/** The same letters can be typed in more than one way. better-auth treats them alike, and so do we. */
const same = (password: string) => password.normalize("NFKC");
const complain = (msg: string, e: unknown) => console.error(JSON.stringify({ level: "error", msg, error: describeError(e) }));

/** A word that everybody thinks of, with a year or a few signs behind it. */
const OBVIOUS = new RegExp(`^(?:p[a@4]ssw[o0]rd|qwerty|letmein|iloveyou|welcome|admin|${BRAND.name.toLowerCase()})[\\W\\d_]*$`);

/** Whether bots would get in with one of their first guesses: a password many people have, the same few letters over and over, or the person's own email. */
export function easyToGuess(password: string, email = ""): boolean {
  const p = same(password).toLowerCase();
  return COMMON.has(p) || new Set(p).size < 4 || OBVIOUS.test(p) || (!!email && [email, email.split("@")[0]].includes(p));
}

export const hash = (password: string): Promise<string> => argon2id(same(password), COST);

/** Knows Argon2id and the scrypt that better-auth used before it. An entry that is neither lets nobody in. */
export async function verify({ hash, password }: { hash: string; password: string }): Promise<boolean> {
  try {
    return hash.startsWith("$argon2id$") ? await check(hash, same(password)) : await checkScrypt({ hash, password });
  } catch (e) {
    complain("a stored password cannot be read", e);
    return false;
  }
}

/** Stores a password that was just typed, and was right, the way we do today. Failing at it must not cost anybody their sign-in. */
export async function renew(userId: string, password: string): Promise<void> {
  const { accounts: A } = schema;
  try {
    const [a] = await db.select({ id: A.id, was: A.password }).from(A).where(and(eq(A.userId, userId), eq(A.providerId, "credential")));
    if (!a?.was || a.was.startsWith(TODAY) || !(await verify({ hash: a.was, password }))) return;
    // Only over the entry we just checked. A password they changed in the meantime stays.
    await db.update(A).set({ password: await hash(password) }).where(and(eq(A.id, a.id), eq(A.password, a.was)));
  } catch (e) {
    complain("an older password could not be stored again", e);
  }
}
