"use client";

import { useState } from "react";
import { forgetBrowser } from "@/app/actions/auth";
import { Form, FormMessage, Submit } from "@/ui/form";

/** For a shared computer. Somebody with an account signs out instead. */
export function ForgetMe() {
  const [sure, setSure] = useState(false);
  if (!sure) return <p className="border-t border-line pt-4 text-sm text-ash">Not your computer? <button type="button" className="link text-ink" onClick={() => setSure(true)}>Clear this list</button></p>;
  return (
    <Form action={forgetBrowser} quiet className="max-w-prose border-l-[6px] border-ink bg-desk p-4 text-sm">
      <p>Clear everything here, and your bag? What you have paid for carries on, and the link in your receipt still opens it. A brief or a price can only be opened again if you kept its private link.</p>
      <div className="mt-3 flex flex-wrap gap-3"><Submit look="stop" small busy="Clearing">Yes, clear it</Submit><button type="button" className="btn btn-sm btn-plain" onClick={() => setSure(false)}>Keep it</button></div>
      <FormMessage />
    </Form>
  );
}
