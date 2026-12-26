import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { hats } from "@/server/account";
import { getViewer } from "@/server/auth/viewer";
import { WorkBar } from "@/ui/work-bar";

export const metadata: Metadata = { title: { default: "Your account", template: "%s | Your account" }, robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return <><Suspense fallback={<div className="h-36 border-b-2 border-ink bg-road" />}><Bar /></Suspense><div className="wrap pb-24">{children}</div></>;
}

async function Bar() {
  const { user, userId } = await getViewer();
  if (!user || !userId) return (
    <WorkBar
      label="Your things" name="Your things"
      action={<p className="flex flex-wrap items-center gap-x-6 text-sm"><Link href="/sign-in?next=/account" className="link py-2 font-bold">Sign in</Link><Link href="/sign-up?next=/account" className="link py-2 font-bold">Create an account</Link></p>}
      tabs={[{ href: "/account", label: "Orders and projects" }, { href: "/account/saved", label: "Saved" }]}
    />
  );
  const h = await hats(userId);
  return (
    <WorkBar
      label="Your account" name={user.name}
      action={
        <nav aria-label="Your other pages" className="flex flex-wrap items-center gap-x-6 text-sm">
          {h.maker && <Link href="/maker" className="link py-2 font-bold">Your workshop</Link>}
          {h.designer && <Link href="/designer" className="link py-2 font-bold">Your studio</Link>}
          {user.role !== "member" && <Link href="/admin" className="link py-2 font-bold">Staff tools</Link>}
          <form action={signOut}><button className="btn-quiet">Sign out</button></form>
        </nav>
      }
      tabs={[{ href: "/account", label: "Orders and projects" }, { href: "/account/messages", label: "Messages", n: h.unreadMessages }, { href: "/account/saved", label: "Saved" }, ...(h.listings ? [{ href: "/account/designs", label: "Your designs" }] : []), { href: "/account/settings", label: "Settings" }]}
    />
  );
}
