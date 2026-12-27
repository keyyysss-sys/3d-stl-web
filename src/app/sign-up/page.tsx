import type { Metadata } from "next";
import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signUp } from "@/app/actions/auth";
import { ownPage } from "@/lib/own-page";
import { getViewer } from "@/server/auth/viewer";
import { Form, Submit, TextField } from "@/ui/form";
import { Gate } from "@/ui/gate";
import { one } from "@/ui/searched";

export const metadata: Metadata = { title: "Create an account" };

const WHY: [RegExp, string][] = [
  [/^\/sell/, "You need an account to print for people, so we know who to pay."],
  [/^\/offer-design|^\/designer/, "You need an account to take design work, so we know who to pay."],
  [/^\/sell-designs/, "You need an account to list designs, so buyers can see who made them."],
];

export default function Page({ searchParams }: PageProps<"/sign-up">) {
  return <Gate title="Create an account"><Suspense fallback={<div className="hold mt-6 h-96" />}><Fields params={searchParams} /></Suspense></Gate>;
}

async function Fields({ params }: { params: PageProps<"/sign-up">["searchParams"] }) {
  const next = ownPage(one((await params).next, 2500));
  if ((await getViewer()).user) redirect(next);
  return (
    <>
      <p className="mt-3">{WHY.find(([r]) => r.test(next))?.[1] ?? "Keeps your orders, briefs and saved designs in one place. Anything you did in this browser comes with you."}</p>
      <Form action={signUp} className="mt-6 grid gap-4">
        <input type="hidden" name="next" value={next} />
        <TextField label="Your name" name="name" autoComplete="name" />
        <TextField label="Email" name="email" type="email" autoComplete="email" />
        <TextField label="Password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters. Three or four words work well." />
        <Submit className="mt-1 w-full" busy="Creating it">Create account</Submit>
      </Form>
      <p className="mt-6 text-sm">Already have one? <Link className="link" href={`/sign-in?next=${encodeURIComponent(next)}`}>Sign in</Link></p>
      <p className="mt-5 border-t border-line pt-5 text-sm text-ash">By creating an account you say that you are 18 or older, and agree to the <Link className="link" href="/terms">terms</Link>. The <Link className="link" href="/privacy">privacy page</Link> says what we keep and who sees it.</p>
    </>
  );
}
