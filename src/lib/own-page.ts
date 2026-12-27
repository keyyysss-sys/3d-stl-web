/**
 * A page of this site to send somebody to, read from an address anybody could have typed. It is read the way a browser
 * reads it, because a browser drops tabs and line breaks: "/<tab>/evil.example" looks like a page of ours and is not one.
 */
export function ownPage(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string" || !next.startsWith("/")) return fallback;
  const here = "http://here.invalid";
  try {
    const u = new URL(next, here), page = u.pathname + u.search + u.hash;
    return u.origin === here && !/^\/[/\\]/.test(page) ? page : fallback;
  } catch {
    return fallback;
  }
}
