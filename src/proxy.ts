import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, VISITOR_COOKIE } from "./server/auth/cookies";
import { openToAll } from "./server/files/listed";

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
    `connect-src 'self'${store}${dev ? " ws:" : ""}`, "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self' https://*.stripe.com",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Our own pictures, and uploaded ones by their id. Nothing else goes through the image resizer. */
const PICTURE = /^\/renders\/[\w-]+\.webp$|^\/api\/files\/([0-9a-f-]{36})$/;

/** The resizer keeps its copies and has no way to drop one, so the question whether anybody may see a picture is asked here, every time. */
async function resizable(url: string): Promise<boolean> {
  const found = PICTURE.exec(url);
  return !!found && (!found[1] || (UUID.test(found[1]) && (await openToAll(found[1]))));
}

/** Gives each browser a private id, so uploads, quotes and the bag work without an account. */
export async function proxy(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/_next/image")) return (await resizable(req.nextUrl.searchParams.get("url") ?? "")) ? NextResponse.next() : new NextResponse("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const known = UUID.test(req.cookies.get(VISITOR_COOKIE)?.value ?? "");
  const id = known ? "" : crypto.randomUUID();
  if (!known) req.cookies.set(VISITOR_COOKIE, id);
  const res = known ? NextResponse.next() : NextResponse.next({ request: { headers: new Headers(req.headers) } });
  if (!known) {
    res.cookies.set(VISITOR_COOKIE, id, cookieOptions(365));
    // Pages that are the same for everyone may be kept by a CDN. With an id on it, it would hand one person's bag and uploads to everybody.
    res.headers.set("cache-control", "private, no-store");
  }
  // Uploaded files never come through here. They set a stricter policy of their own.
  if (!req.nextUrl.pathname.startsWith("/api/")) {
    const local = ["localhost", "127.0.0.1"].includes(req.nextUrl.hostname);
    res.headers.set("content-security-policy", local ? policy().replace("; upgrade-insecure-requests", "") : policy());
    res.headers.set("x-frame-options", "DENY");
    res.headers.set("permissions-policy", "geolocation=(self), camera=(), microphone=(), payment=()");
    if (!local) res.headers.set("strict-transport-security", "max-age=31536000");
  }
  return res;
}

export const config = { matcher: ["/_next/image", "/((?!_next/|img/|api/webhooks|api/health|api/files/|.*\\.[a-z0-9]+$).*)"] };
