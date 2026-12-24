import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireUser } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { Status } from "@/ui/bits";
import { ResendButton } from "@/ui/resend-button";
import { NameForm, PasswordForm } from "./forms";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <Suspense fallback={<div className="hold mt-10 h-[50vh]" />}><Settings /></Suspense>;
}

const Row = ({ title, children }: { title: string; children: ReactNode }) => <section className="grid gap-x-10 gap-y-4 border-t border-line py-8 first:border-t-2 first:border-ink md:grid-cols-[15rem_minmax(0,28rem)]"><h2 className="text-lg">{title}</h2><div>{children}</div></section>;

async function Settings() {
  const { user } = await requireUser("/account/settings");
  return (
    <>
      <h1 className="mt-10 mb-6 text-2xl">Settings</h1>
      <div>
      <Row title="Your name"><NameForm name={user.name} /></Row>
      <Row title="Email">
        <p className="break-words"><b>{user.email}</b> <span className="ml-1 align-middle"><Status tone={user.emailVerified ? "off" : "wait"}>{user.emailVerified ? "Confirmed" : "Not confirmed"}</Status></span></p>
        <p className="mt-2 text-sm text-ash">Receipts and order updates go here.{!user.emailVerified && !emailLive() && " This test site does not send email, so someone with staff access has to open the confirmation link for you."}</p>
        {!user.emailVerified && emailLive() && <ResendButton />}
      </Row>
      <Row title="Password"><PasswordForm /></Row>
      <Row title="Your information"><p>The <Link href="/privacy" className="link">privacy page</Link> says what we keep, who can see it, and how to ask for a copy or have it removed.</p></Row>
      </div>
    </>
  );
}
