"use client";

import { useState } from "react";
import { takeDownDesign } from "@/app/actions/designing";
import { Form, FormMessage, Submit } from "@/ui/form";

export function TakeDown({ id, listed }: { id: string; listed: boolean }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="btn-quiet mt-1 text-sm" onClick={() => setSure(true)}>{listed ? "Take it down" : "Withdraw it"}</button>;
  return (
    <Form action={takeDownDesign} quiet className="mt-3 max-w-lg border-l-[6px] border-ink bg-desk p-4 text-sm">
      <input type="hidden" name="id" value={id} />
      <p>{listed ? "Take this off the site? Prints already ordered will still be made. To list it again, send it in as a new design." : "Withdraw this? We will stop checking it."}</p>
      <div className="mt-3 flex flex-wrap gap-3"><Submit look="stop" small busy="Taking it down">{listed ? "Yes, take it down" : "Yes, withdraw it"}</Submit><button type="button" className="btn btn-sm btn-plain" onClick={() => setSure(false)}>Keep it</button></div>
      <FormMessage />
    </Form>
  );
}
