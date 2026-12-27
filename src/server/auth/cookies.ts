export const VISITOR_COOKIE = "fettle_visitor";
/** Says that this browser has only looked around. Until it does something, `scripts/ready.mjs` gives it the same pages as everybody else. */
export const NEW_COOKIE = "fettle_new";
/** Orders, briefs and prices this browser may open because someone followed the private link in an email. */
export const KEYS_COOKIE = "fettle_orders";
export const PLACE_COOKIE = "fettle_place";
export const BAG_LIMIT = 20;

export const cookieOptions = (days: number) => ({ httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: days * 86_400, secure: (process.env.APP_URL ?? "").startsWith("https://") });

export function parseKeys(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (raw ?? "").split("~")) {
    const m = /^([A-Z]-[2-9A-Z]{4,12}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.([\w-]{20,64})$/.exec(part);
    if (m) out[m[1]] = m[2];
  }
  return out;
}
/** Newest first, and only as many as fit comfortably in a cookie. */
export const addKey = (raw: string | undefined, code: string, token: string) =>
  [`${code}.${token}`, ...Object.entries(parseKeys(raw)).filter(([c]) => c !== code).map(([c, t]) => `${c}.${t}`)].slice(0, 25).join("~");
