import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { resetPassword } from "@/app/actions/auth";
import { Form, Submit, TextField } from "@/ui/form";
import { Gate } from "@/ui/gate";
import { one } from "@/ui/searched";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/reset">) {
  return <Gate title="Choose a new password"><Suspense fallback={<div className="hold mt-6 h-40" />}><Fields params={searchParams} /></Suspense></Gate>;
}

async function Fields({ params }: { params: PageProps<"/reset">["searchParams"] }) {
  const token = one((await params).token, 200);
  if (!token) return <p className="mt-3">This link is missing a piece. <Link className="link" href="/forgot">Ask for a new one</Link>.</p>;
  return (
    <Form action={resetPassword} className="mt-6 grid gap-4">
      <input type="hidden" name="token" value={token} />
      <TextField label="New password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters. This signs out your other devices." />
      <Submit className="mt-1 w-full" busy="Saving">Save new password</Submit>
    </Form>
  );
}
