import "server-only";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { visitorAddress } from "../../lib/address";
import type { Viewer } from "../files/service";
import { env } from "../env";
import { keyFor } from "../keys";
import { auth } from "./index";
import { KEYS_COOKIE, VISITOR_COOKIE, parseKeys } from "./cookies";

export type Role = "member" | "support" | "admin";
export type SessionUser = { id: string; name: string; email: string; emailVerified: boolean; role: Role };
export type FullViewer = Viewer & { user: SessionUser | null; orderKeys: Record<string, string> };

/** Who is asking: a signed-in person, an anonymous browser, or both. Read once per request. */
export const getViewer = cache(async (): Promise<FullViewer> => {
  const jar = await cookies();
  await io(); // Checking a session reads the clock, which must not happen while a page is being prerendered.
  // The jar already holds what an action just set, and the request does not. After a new password that is another session.
  const asked = new Headers(await headers());
  asked.set("cookie", jar.toString());
  const session = await auth().api.getSession({ headers: asked });
  const u = session?.user;
  const user = u ? { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, role: ((u as { role?: string }).role ?? "member") as Role } : null;
  return { userId: user?.id ?? null, visitorId: jar.get(VISITOR_COOKIE)?.value ?? null, orderKeys: parseKeys(jar.get(KEYS_COOKIE)?.value), staff: user?.role === "support" || user?.role === "admin", from: keyFor("address", await clientIp()), user };
});

/** For pages that only make sense with an account. Sends people back here after signing in. */
export async function requireUser(back: string): Promise<FullViewer & { user: SessionUser; userId: string }> {
  const v = await getViewer();
  if (!v.user) redirect(`/sign-in?next=${encodeURIComponent(back)}`);
  return v as FullViewer & { user: SessionUser; userId: string };
}

/** Staff pages do not admit they exist to anyone else. */
export async function requireStaff(role: "support" | "admin" = "support"): Promise<FullViewer & { user: SessionUser; userId: string }> {
  const v = await getViewer();
  if (!v.user || !(v.user.role === "admin" || (role === "support" && v.user.role === "support"))) notFound();
  return v as FullViewer & { user: SessionUser; userId: string };
}

export async function clientIp(): Promise<string> {
  return visitorAddress(await headers(), { proxies: env().TRUSTED_PROXIES, header: env().VISITOR_ADDRESS_HEADER });
}
