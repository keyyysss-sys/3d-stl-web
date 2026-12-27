import type { Metadata } from "next";
import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signIn } from "@/app/actions/auth";
import { ownPage } from "@/lib/own-page";
import { getViewer } from "@/server/auth/viewer";
import { Notice } from "@/ui/bits";
import { Form, Submit, TextField } from "@/ui/form";
import { Gate } from "@/ui/gate";
import { one } from "@/ui/searched";

export const metadata: Metadata = { title: "Sign in" };

export default function Page({ searchParams }: PageProps<"/sign-in">) {
  return <Gate title="Sign in"><Suspense fallback={<div className="hold mt-6 h-72" />}><Fields params={searchParams} /></Suspense></Gate>;
}

async function Fields({ params }: { params: PageProps<"/sign-in">["searchParams"] }) {
  const p = await params, next = ownPage(one(p.next, 2500)), confirming = next.startsWith("/verify");
  if ((await getViewer()).user) redirect(next);
  return (
    <>
      {one(p.reset) && <Notice className="mt-5">Your new password is set. Sign in with it now.</Notice>}
      {one(p.deleted) && <Notice className="mt-5" title="Your account is deleted">Thank you for having been here. You can still buy without an account.</Notice>}
      {confirming && <Notice className="mt-5">Sign in to finish, so we know the account is yours. If you never made one here, somebody else typed your address: close this page and nothing happens.</Notice>}
      <Form action={signIn} className="mt-6 grid gap-4">
        <input type="hidden" name="next" value={next} />
        <TextField label="Email" name="email" type="email" autoComplete="email" />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" />
        <Submit className="mt-1 w-full" busy="Signing in">Sign in</Submit>
      </Form>
      <p className="mt-6 flex flex-wrap justify-between gap-x-6 gap-y-2 text-sm"><Link className="link" href="/forgot">Forgot your password?</Link><Link className="link" href={`/sign-up?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
      <p className="mt-6 border-t border-line pt-5 text-sm text-ash">You do not need an account to buy something. If you ordered as a guest, open the link in your email.</p>
    </>
  );
}
