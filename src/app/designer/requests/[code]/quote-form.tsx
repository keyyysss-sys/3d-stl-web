"use client";

import { useState } from "react";
import { passOnBrief, sendProposal } from "@/app/actions/designing";
import { money } from "@/lib/format";
import { perHour } from "@/lib/wage";
import { platformFee } from "@/server/quotes/pricing";
import { Form, FormMessage, MoneyField, Submit, TextArea, TextField } from "@/ui/form";
import { Hourly } from "@/ui/hourly";

export type Quoted = { priceCents: number; deliveryDays: number; revisions: number; scope: string };

type Asked = { code: string; customer: string; feeBps: number; /** The casual minimum, when we know it. */ wage: number | null };

export function QuoteForm({ code, customer, feeBps, wage, quote, onDone }: Asked & { quote?: Quoted; onDone?: () => void }) {
  const [price, setPrice] = useState(quote ? String(quote.priceCents / 100) : ""), [hours, setHours] = useState("");
  const cents = Math.round((Number.parseFloat(price.replace(/[$,\s]/g, "")) || 0) * 100), keep = cents - platformFee(cents, feeBps);
  return (
    <Form action={sendProposal} onDone={(s) => { if (!s.error) onDone?.(); }} className="grid gap-5">
      <input type="hidden" name="code" value={code} />
      <div>
        <MoneyField label="Your price for the whole job" name="priceCents" value={price} onChange={(e) => setPrice(e.target.value)} />
        <p aria-live="polite" className="figures mt-1.5 text-sm">{cents >= 1000 ? <>You keep <b>{money(keep)}</b> after our {feeBps / 100}%.</> : <span className="text-ash">We keep {feeBps / 100}% of it. The smallest job is $10.</span>}</p>
      </div>
      {/* It has no name, so it stays in this browser. */}
      <label className="block text-sm"><span className="mb-1.5 block font-bold">Hours it will take you <span className="font-normal text-ash">(optional)</span></span><input className="input" inputMode="decimal" maxLength={5} value={hours} onChange={(e) => setHours(e.target.value)} /><span aria-live="polite" className="mt-1.5 block">{perHour(keep, hours) !== null ? <Hourly keepCents={keep} hours={hours} wage={wage} /> : <span className="text-ash">Only to work out what you make an hour. {customer} does not see it.</span>}</span></label>
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField label="Days to finish" name="deliveryDays" inputMode="numeric" defaultValue={quote?.deliveryDays} maxLength={3} />
        <TextField label="Rounds of changes" name="revisions" inputMode="numeric" defaultValue={quote?.revisions ?? 2} maxLength={2} />
      </div>
      <TextArea label="What they get" name="scope" rows={6} maxLength={4000} defaultValue={quote?.scope} hint={`Say what you will draw, which files ${customer} gets, and what would cost extra.`} />
      <div><Submit look={quote ? "plain" : "go"} className="max-sm:w-full" busy="Sending">{quote ? "Send the new quote" : "Send quote"}</Submit></div>
    </Form>
  );
}

/** A quote that has been sent, and a way to change it while nobody has accepted it. */
export function SentQuote(p: Asked & { quote: Quoted }) {
  const [changing, setChanging] = useState(false);
  return changing
    ? <div className="mt-6 border-t border-line pt-5"><QuoteForm {...p} onDone={() => setChanging(false)} /><button type="button" className="btn-quiet mt-2 text-sm" onClick={() => setChanging(false)}>Keep it as it is</button></div>
    : <button type="button" className="btn btn-plain mt-6" onClick={() => setChanging(true)}>Change your quote</button>;
}

export function Pass({ code, undo, quoted }: { code: string; undo?: boolean; quoted?: boolean }) {
  return (
    <Form action={passOnBrief} quiet>
      <input type="hidden" name="code" value={code} />{undo && <input type="hidden" name="undo" value="1" />}
      <Submit look={undo ? "plain" : "quiet"} className={undo ? undefined : "text-sm"} busy="Saving">{undo ? "I changed my mind" : quoted ? "Take my quote back and pass" : "Pass on this one"}</Submit>
      <FormMessage />
    </Form>
  );
}
