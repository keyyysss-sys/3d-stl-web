import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, VISITOR_COOKIE } from "./server/auth/cookies";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * What a page may load. Scripts are allowed inline because pages are built ahead of time and cannot carry a
 * fresh nonce. Everything people type is escaped by React and never inserted as HTML.
 */
function policy(): string {
  const dev = process.env.NODE_ENV !== "production";
  const store = process.env.STORAGE_DRIVER === "s3" && process.env.S3_ENDPOINT ? ` ${new URL(process.env.S3_ENDPOINT).origin}` : "";
  return [
    "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", `img-src 'self' blob: data:${store}`, "font-src 'self'",
    `connect-src 'self'${store}${dev ? " ws:" : ""}`, "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self' https://checkout.stripe.com https://connect.stripe.com",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Gives each browser a private id, so uploads, quotes and the bag work without an account. */
export function proxy(req: NextRequest) {
  const known = UUID.test(req.cookies.get(VISITOR_COOKIE)?.value ?? "");
  const id = known ? "" : crypto.randomUUID();
  if (!known) req.cookies.set(VISITOR_COOKIE, id);
  const res = known ? NextResponse.next() : NextResponse.next({ request: { headers: new Headers(req.headers) } });
  if (!known) res.cookies.set(VISITOR_COOKIE, id, cookieOptions(365));
  // Files people upload are sent with a stricter policy of their own.
  if (!req.nextUrl.pathname.startsWith("/api/")) {
    const local = ["localhost", "127.0.0.1"].includes(req.nextUrl.hostname);
    res.headers.set("content-security-policy", local ? policy().replace("; upgrade-insecure-requests", "") : policy());
    res.headers.set("x-frame-options", "DENY");
    res.headers.set("permissions-policy", "geolocation=(self), camera=(), microphone=(), payment=()");
    if (!local) res.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
  return res;
}

export const config = { matcher: ["/((?!_next/|img/|api/webhooks|api/health|.*\\.[a-z0-9]+$).*)"] };
