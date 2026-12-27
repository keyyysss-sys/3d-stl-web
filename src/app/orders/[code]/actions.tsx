"use client";

import { useState } from "react";
import { askAgain, cancel, orderAgain, received, reportOrder, review, wait } from "@/app/actions/orders";
import { Form, FormMessage, SelectField, Submit, TextArea } from "@/ui/form";

const Code = ({ code }: { code: string }) => <input type="hidden" name="code" value={code} />;

export function ReceivedButton({ code, label }: { code: string; label: string }) {
  return <Form action={received} quiet><Code code={code} /><Submit busy="Saving">{label}</Submit><FormMessage /></Form>;
}
export function WaitButton({ code }: { code: string }) {
  return <Form action={wait} quiet><Code code={code} /><Submit busy="Saving">Wait for a maker</Submit><FormMessage /></Form>;
}
export function AskThemButton({ code, maker }: { code: string; maker: string }) {
  return <Form action={askAgain} quiet><Code code={code} /><Submit busy="Asking">{`Ask ${maker} again`}</Submit><FormMessage /></Form>;
}
export function AgainButton({ code, label = "Order this again", look = "quiet" }: { code: string; label?: string; look?: "quiet" | "go" }) {
  return <Form action={orderAgain} quiet><Code code={code} /><Submit look={look} className={look === "quiet" ? "text-sm" : undefined} busy="Pricing">{label}</Submit><FormMessage /></Form>;
}
export function CancelButton({ code, total, stays, look = "quiet" }: { code: string; total: string; /** What does not come back, and why. */ stays?: string; /** Louder when it is one of the things the page asks them to choose from. */ look?: "quiet" | "plain" | "go" }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className={look === "quiet" ? "btn-quiet text-sm" : `btn btn-${look}`} onClick={() => setSure(true)}>{look === "quiet" ? "Cancel this order" : `Get ${total} back`}</button>;
  return (
    <Form action={cancel} quiet className="border-l-[6px] border-ink bg-desk p-4 text-sm">
      <Code code={code} />
      <p>Cancel and get {total} back? {stays && `${stays} `}This cannot be undone.</p>
      <div className="mt-3 flex flex-wrap gap-3"><Submit look="stop" small busy="Cancelling">Yes, cancel it</Submit><button type="button" className="btn btn-sm btn-plain" onClick={() => setSure(false)}>Keep it</button></div>
      <FormMessage />
    </Form>
  );
}
const PRINT = ["It has not arrived", "It arrived broken", "It is the wrong size or shape", "The quality is not good enough", "It is the wrong material or colour", "It hurt somebody, or could have", "Something else"];
const DESIGN = ["I have not heard from the designer", "The files do not match what we agreed", "The files do not open or print", "Something else"];

export function ProblemForm({ code, design }: { code: string; design?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-quiet text-sm" onClick={() => setOpen(true)}>Report a problem</button>;
  return (
    <Form action={reportOrder} className="w-full border-l-[6px] border-ink bg-desk p-4">
      <Code code={code} />
      <SelectField label="What went wrong?" name="problem" placeholder="Choose one" options={(design ? DESIGN : PRINT).map((v) => ({ value: v, label: v }))} />
      <TextArea className="mt-4" label="Tell us more" name="detail" rows={4} maxLength={2000} hint="A person reads this. You can add photos in the messages." />
      <div className="mt-4 flex flex-wrap gap-3"><Submit look="plain" small busy="Sending">Send report</Submit><button type="button" className="btn-quiet text-sm" onClick={() => setOpen(false)}>Close</button></div>
    </Form>
  );
}
export function ReviewForm({ code }: { code: string }) {
  return (
    <Form action={review} className="max-w-lg">
      <Code code={code} />
      <fieldset>
        <legend className="mb-2 text-sm font-bold">Your rating</legend>
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map((n) => <label key={n} className="choice size-13 cursor-pointer items-center justify-center text-lg font-extrabold has-[:checked]:bg-ink has-[:checked]:text-paper"><input type="radio" name="rating" value={n} className="sr-only" />{n}<span className="sr-only"> out of 5</span></label>)}
        </div>
        <p className="mt-1.5 flex w-[18.25rem] justify-between text-xs text-ash"><span>Poor</span><span>Excellent</span></p>
      </fieldset>
      <TextArea className="mt-4" label="What should others know?" name="body" optional rows={3} maxLength={2000} />
      <Submit look="plain" className="mt-4" busy="Posting">Post review</Submit>
    </Form>
  );
}
