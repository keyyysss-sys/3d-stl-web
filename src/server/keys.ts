import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/** What a private link in an email opens. "address" opens nothing: it stands for a visitor's address where we would rather not keep the address itself. */
type Opens = "order" | "quote" | "unfinished" | "address";

/** The key in a private link. Worked out from the id, not stored, so a copy of the database opens nothing. */
export const keyFor = (what: Opens, id: string) => createHmac("sha256", env().AUTH_SECRET).update(`${what}:${id}`).digest("base64url").slice(0, 32);

export function keyFits(what: Opens, id: string, key: string | undefined): boolean {
  const a = Buffer.from(keyFor(what, id)), b = Buffer.from(key ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}
