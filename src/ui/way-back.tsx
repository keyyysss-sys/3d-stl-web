"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import type { State } from "@/server/action";
import { Form, FormMessage, Submit, TextField } from "./form";

type Props = {
  what: "brief" | "price"; action: (prev: State, form: FormData) => Promise<State>; send: Record<string, string>; onDone?: () => void; className?: string;
  /** Opens this page on any device. */ link: string; /** Where we write already, if they asked us to. */ email: string | null; /** Emails really go out. */ live: boolean;
};

/**
 * For somebody without an account who is waiting for an answer. We do not ask for their email. This says where to find
 * the page again, and has two other ways back for people who want them.
 */
export function WayBack({ what, action, send, onDone, link, email, live, className }: Props) {
  const [typing, setTyping] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className={cx("border-t border-line pt-4 text-sm", className)}>
      <p className="max-w-prose">{!email ? <>Come back whenever you like. This page is under <b>Your things</b> at the top of the site, in this browser.</> : live ? <>We will write to <b className="break-all">{email}</b> when somebody answers.</> : <>We have kept <b className="break-all">{email}</b>, but this test site does not send email. Look here for answers.</>}</p>
      {typing ? (
        <Form action={action} quiet onDone={() => { setTyping(false); onDone?.(); }} className="mt-3 max-w-md">
          {Object.entries(send).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <TextField label="Email" name="email" type="email" autoComplete="email" inputMode="email" autoFocus hint={`Only about this ${what}.`} />
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1"><Submit look="plain" small busy="Saving">Write to me</Submit><button type="button" className="btn-quiet" onClick={() => setTyping(false)}>Never mind</button></div>
          <FormMessage />
        </Form>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-x-6">
          <button type="button" className="btn-quiet" onClick={() => setTyping(true)}>{email ? "Use another email" : "Email me when somebody answers"}</button>
          <button type="button" className="btn-quiet" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false)) ?? setCopied(false)}>Copy a private link</button>
        </div>
      )}
      <p role="status" className={copied ? "max-w-prose text-ash" : "sr-only"}>{copied && `Copied. It opens this ${what} on any device, for anyone who has it.`}</p>
      {copied === false && <TextField className="max-w-md" label="Private link" name="link" readOnly value={link} hint={`Copy this. It opens the ${what} on any device, for anyone who has it.`} onFocus={(e) => e.target.select()} />}
    </div>
  );
}
