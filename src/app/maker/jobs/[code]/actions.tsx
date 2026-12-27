"use client";

import { useState } from "react";
import { CARRIERS, DECLINE_REASONS } from "@/config";
import { acceptJob, declineJob, giveUpJob, handOverJob, postJob, readyJob, startJob } from "@/app/actions/making";
import { Form, FormMessage, SelectField, Submit, TextArea, TextField } from "@/ui/form";

const Id = ({ id }: { id: string }) => <input type="hidden" name="orderId" value={id} />;

export function Answer({ id, prints }: { id: string; prints: number }) {
  const [no, setNo] = useState(false);
  if (no) return (
    <Form action={declineJob} className="max-w-md">
      <Id id={id} />
      <SelectField label={prints > 1 ? "Why not these?" : "Why not this one?"} name="reason" placeholder="Choose one" options={DECLINE_REASONS.map((v) => ({ value: v, label: v }))} hint="The customer does not see this. If you say it should not be printed, our team looks at it before anyone else is asked." />
      <div className="mt-4 flex flex-wrap items-center gap-5"><Submit look="plain" busy="Passing it on">Pass it on</Submit><button type="button" className="btn-quiet" onClick={() => setNo(false)}>Back</button></div>
    </Form>
  );
  return <Form action={acceptJob} quiet><Id id={id} /><div className="flex flex-wrap items-center gap-x-6 gap-y-2"><Submit busy="Accepting">{prints > 2 ? `Accept all ${prints} prints` : prints === 2 ? "Accept both prints" : "Accept this job"}</Submit><button type="button" className="btn-quiet" onClick={() => setNo(true)}>{prints > 1 ? "I cannot take them" : "I cannot take it"}</button></div><FormMessage /></Form>;
}

export const Start = ({ id }: { id: string }) => <Form action={startJob} quiet><Id id={id} /><Submit busy="Saving">I have started printing</Submit><FormMessage /></Form>;
export const Ready = ({ id }: { id: string }) => <Form action={readyJob} quiet><Id id={id} /><Submit busy="Telling them">It is ready to collect</Submit><FormMessage /></Form>;
export const HandOver = ({ id }: { id: string }) => <Form action={handOverJob} quiet><Id id={id} /><Submit busy="Saving">They have collected it</Submit><FormMessage /></Form>;

export function Post({ id }: { id: string }) {
  return (
    <Form action={postJob} quiet className="max-w-xl">
      <Id id={id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Who is delivering it?" name="carrier" placeholder="Choose one" options={CARRIERS.map((v) => ({ value: v, label: v }))} />
        <TextField label="Tracking number" name="trackingNumber" optional autoComplete="off" maxLength={60} />
      </div>
      <Submit className="mt-5" busy="Saving">I have posted it</Submit>
      <FormMessage />
    </Form>
  );
}

export function GiveUp({ id, prints, handPriced }: { id: string; prints: number; handPriced: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-quiet text-sm" onClick={() => setOpen(true)}>I can no longer make this</button>;
  return (
    <Form action={giveUpJob} className="border-l-[6px] border-ink bg-desk p-4">
      <Id id={id} />
      <TextArea label="What happened?" name="reason" rows={3} maxLength={500} hint={`${handPriced ? "You worked this price out yourself, so nobody else can take it on and the customer can have their money back" : `${prints > 1 ? "Everything in the parcel goes" : "The job goes"} to another maker at the same price`}. The customer is told, but does not see your reason.`} />
      <div className="mt-4 flex flex-wrap gap-4"><Submit look="stop" small busy="Handing it back">Hand it back</Submit><button type="button" className="btn-quiet text-sm" onClick={() => setOpen(false)}>Keep it</button></div>
    </Form>
  );
}

export function Copy({ text, children }: { text: string; children: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn-quiet text-sm" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2500); }).catch(() => {})}><span aria-live="polite">{done ? "Copied" : children}</span></button>;
}
