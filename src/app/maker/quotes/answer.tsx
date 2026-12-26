"use client";

import { useState } from "react";
import { answerQuote } from "@/app/actions/making";
import { Form, FormMessage, MoneyField, Submit, TextArea, TextField } from "@/ui/form";

export function AnswerQuote({ id, collect, first, who }: { id: string; collect: boolean; first: boolean; who: string }) {
  const [no, setNo] = useState(false);
  return (
    <Form action={answerQuote} quiet>
      <input type="hidden" name="id" value={id} />
      {!no && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <MoneyField label="Your price to print it" name="itemsCents" />
            {collect ? <input type="hidden" name="shippingCents" value="0" /> : <MoneyField label={`Postage to ${who}`} name="shippingCents" />}
            <TextField label="Working days to make it" name="productionDays" inputMode="numeric" />
          </div>
          <TextArea className="mt-4" label="Anything they should know" name="note" optional rows={2} maxLength={1000} />
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        {no ? <><Submit look="plain" name="decline" value="1" busy="Passing">Yes, pass on this one</Submit><button type="button" className="btn-quiet" onClick={() => setNo(false)}>Back</button></>
          : <><Submit look={first ? "go" : "plain"} busy="Sending">Send this price</Submit><button type="button" className="btn-quiet" onClick={() => setNo(true)}>I cannot make this</button></>}
      </div>
      <FormMessage />
    </Form>
  );
}
