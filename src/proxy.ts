import { NextResponse, type NextRequest } from "next/server";
import { notOpenYet } from "./lib/not-open";
import { missingSettings } from "./lib/settings";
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
    `connect-src 'self'${store}${dev ? " ws:" : ""}`, "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self' https://*.stripe.com",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Our own pictures, and uploaded ones by their id. Nothing else goes through the image resizer. */
const PICTURE = /^\/renders\/[\w-]+\.webp$|^\/api\/files\/([0-9a-f-]{36})$/;

/**
 * Whether anybody may open this file. Some hosts, Netlify among them, run this file away from the server, where the database driver
 * does not load. So nothing here may import the database: `/api/files/[id]/open` looks it up. Only a plain yes counts.
 */
async function openToAll(req: NextRequest, id: string): Promise<boolean> {
  // Next sets PORT where it runs its own server, and that server is right here. Elsewhere the site's own address is the way in, and a
  // site that is closed to the public also wants the visitor's cookies.
  const port = process.env.PORT;
  const res = await fetch(new URL(`/api/files/${id}/open`, port ? `http://127.0.0.1:${port}` : req.nextUrl.origin), {
    headers: port ? {} : { cookie: req.headers.get("cookie") ?? "" }, cache: "no-store", redirect: "manual",
  }).catch(() => null);
  return res?.status === 204;
}

/** The resizer keeps its copies and has no way to drop one, so the question whether anybody may see a picture is asked here, every time. */
async function resizable(req: NextRequest): Promise<boolean> {
  const found = PICTURE.exec(req.nextUrl.searchParams.get("url") ?? "");
  return !!found && (!found[1] || (UUID.test(found[1]) && (await openToAll(req, found[1]))));
}

/**
 * Next can be asked to run any function whose answers it keeps, numbers for staff among them, with whatever somebody sends. Their addresses are
 * random and new in every build, and none of our pages ever sends one to a browser. So whoever asks for one has no business here. These start
 * with a first bit that is set.
 */
const INNER = /^[89a-f]/i;

/** Answers for the whole site until it has what it needs, and says what that is. */
function notOpen(req: NextRequest): NextResponse | null {
  // Netlify keeps nothing that is written to disk.
  const missing = process.env.NODE_ENV === "production" ? missingSettings(process.env, !("Netlify" in globalThis)) : [];
  if (!missing.length) return null;
  const headers = { "cache-control": "no-store", "retry-after": "3600" };
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "The site is not open yet." }, { status: 503, headers });
  return new NextResponse(notOpenYet(missing), { status: 503, headers: { ...headers, "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
}

/**
 * Gives a browser a private id the first time it does something, so uploads, quotes and the bag work without an account. Somebody who only looks
 * gets no cookie at all. That is less to explain to them, and it lets `scripts/ready.mjs` and a CDN give everybody who looks the same page.
 */
export async function proxy(req: NextRequest) {
  const closed = notOpen(req);
  if (closed) return closed;
  if (INNER.test(req.headers.get("next-action") ?? "")) return new NextResponse("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (req.nextUrl.pathname.startsWith("/_next/image")) return (await resizable(req)) ? NextResponse.next() : new NextResponse("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const had = req.cookies.get(VISITOR_COOKIE)?.value, known = UUID.test(had ?? ""), id = known || ["GET", "HEAD", "OPTIONS"].includes(req.method) ? "" : crypto.randomUUID();
  if (id) req.cookies.set(VISITOR_COOKIE, id);
  else if (!known) req.cookies.delete(VISITOR_COOKIE);
  const res = id || (had && !known) ? NextResponse.next({ request: { headers: new Headers(req.headers) } }) : NextResponse.next();
  if (id) {
    res.cookies.set(VISITOR_COOKIE, id, cookieOptions(365));
    // A CDN that kept this would hand one person's bag and uploads to everybody.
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

export const config = { matcher: [{ source: "/:path*", has: [{ type: "header", key: "next-action" }] }, "/_next/image", "/((?!_next/|img/|api/webhooks|api/health|api/track|api/files/|.*\\.[a-z0-9]+$).*)"] };
