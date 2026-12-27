import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "@/ui/link";
import { Suspense } from "react";
import { BRAND } from "@/config";
import { readMoveLink } from "@/server/auth/move";
import { requireUser } from "@/server/auth/viewer";
import { Gate } from "@/ui/gate";
import { one } from "@/ui/searched";
import { UseNewEmail } from "./confirm";

export const metadata: Metadata = { title: "Use a new email", referrer: "no-referrer", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/verify/new-email">) {
  return <Gate title="Use a new email"><Suspense fallback={<div className="hold mt-6 h-24" />}><Confirm params={searchParams} /></Suspense></Gate>;
}

async function Confirm({ params }: { params: PageProps<"/verify/new-email">["searchParams"] }) {
  const token = one((await params).token, 200) ?? "";
  await io(); // Whether a link has run out depends on the clock.
  const link = await readMoveLink(token);
  if (!link) return <p className="mt-3">This link no longer works. Links last three days, work once, and stop when you ask for another one or change your password. Ask for a new one from <Link className="link" href="/account/settings">your settings</Link>.</p>;
  const { user } = await requireUser(`/verify/new-email?token=${encodeURIComponent(token)}`), to = link.to;
  if (user.id !== link.userId) return <p className="mt-3 break-words">This link is for another account than the one you are signed in to, which is {user.email}. Sign out, sign in to the account that asked for it, and open the link again. If you did not ask for it, close this page and nothing changes.</p>;
  return (
    <>
      <p className="mt-3 break-words">Your account on {BRAND.name} will use <b>{to}</b>. You sign in with it from then on, and messages about your orders go there.</p>
      <UseNewEmail token={token} />
    </>
  );
}
