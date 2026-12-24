import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, VISITOR_COOKIE } from "./server/auth/cookies";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Gives each browser a private id, so uploads, quotes and the bag work without an account. */
export function proxy(req: NextRequest) {
  if (UUID.test(req.cookies.get(VISITOR_COOKIE)?.value ?? "")) return NextResponse.next();
  const id = crypto.randomUUID();
  req.cookies.set(VISITOR_COOKIE, id);
  const res = NextResponse.next({ request: { headers: new Headers(req.headers) } });
  res.cookies.set(VISITOR_COOKIE, id, cookieOptions(365));
  return res;
}

export const config = { matcher: ["/((?!_next/|img/|api/webhooks|api/health|.*\\.[a-z0-9]+$).*)"] };
