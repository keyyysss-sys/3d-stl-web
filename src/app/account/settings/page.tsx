import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense, type ReactNode } from "react";
import { movingTo } from "@/server/auth/move";
import { requireUser } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { Notice, Status } from "@/ui/bits";
import { Block, Holding, Line } from "@/ui/hold";
import { ResendButton } from "@/ui/resend-button";
import { one } from "@/ui/searched";
import { DeleteForm, EmailForm, NameForm, PasswordForm } from "./forms";

export const metadata: Metadata = { title: "Settings" };

type Props = PageProps<"/account/settings">;
export default function Page({ searchParams }: Props) {
  return <Suspense fallback={<Holding><h1 className="mt-10 mb-6 text-2xl">Settings</h1>{[0, 1, 2].map((i) => <div key={i} className="grid gap-x-10 gap-y-4 border-t border-line py-8 md:grid-cols-[15rem_minmax(0,28rem)]"><Line className="w-28 text-lg" /><Block className="h-32" /></div>)}</Holding>}><Settings params={searchParams} /></Suspense>;
}

const Row = ({ title, children }: { title: string; children: ReactNode }) => <section className="grid gap-x-10 gap-y-4 border-t border-line py-8 first:border-t-2 first:border-ink md:grid-cols-[15rem_minmax(0,28rem)]"><h2 className="text-lg">{title}</h2><div>{children}</div></section>;

async function Settings({ params }: { params: Props["searchParams"] }) {
  const { user } = await requireUser("/account/settings"), [q, next] = await Promise.all([params, movingTo(user.id)]);
  return (
    <>
      <h1 className="mt-10 mb-6 text-2xl">Settings</h1>
      {one(q.moved) && <Notice className="mb-8" title="Your email has changed">You sign in with {user.email} from now on.</Notice>}
      <div>
      <Row title="Your name"><NameForm name={user.name} /></Row>
      <Row title="Email">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5"><b className="min-w-0 break-words">{user.email}</b> <Status tone={user.emailVerified ? "off" : "wait"}>{user.emailVerified ? "Confirmed" : "Not confirmed"}</Status></p>
        <p className="mt-2 text-sm text-ash">Receipts and order updates go here.{!user.emailVerified && !emailLive() && " This test site does not send email, so someone with staff access has to open the confirmation link for you."}</p>
        {!user.emailVerified && emailLive() && <ResendButton />}
        {next && <p className="mt-4 text-sm break-words">{emailLive() ? <>We wrote to <b>{next}</b>. Your email changes once you open the link in that message and press the button.</> : <>The message for <b>{next}</b> is written but not sent. Your email changes once somebody with staff access has opened its link for you.</>}</p>}
        <EmailForm />
      </Row>
      <Row title="Password"><PasswordForm /></Row>
      <Row title="Your information">
        <p>One file with everything we hold about you: your details, orders, messages and the rest. The <Link href="/privacy" className="link">privacy page</Link> says who can see it and how long we keep it.</p>
        <form action="/api/account/data" method="post" className="mt-4"><button className="btn btn-sm btn-plain">Download my information</button></form>
      </Row>
      <Row title="Delete your account">
        <p>Your name, email, addresses, saved things and unused prices go straight away. Files that no order needs go within two days. Tax law makes us keep what was paid and when, without your name.</p>
        <p className="mt-2 mb-4 text-sm text-ash">You can do this once your orders and jobs are finished and everybody is paid.</p>
        <DeleteForm />
      </Row>
      </div>
    </>
  );
}
