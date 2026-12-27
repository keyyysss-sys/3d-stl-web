"use client";

import { useState } from "react";
import { deletePrice } from "@/app/actions/shop";
import { Form, FormMessage, Submit } from "@/ui/form";

/** Beside a price nobody ordered. Asks once, because the file somebody sent for it goes too. */
export function DeletePrice({ id, title }: { id: string; title: string }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="link text-sm text-ash" aria-label={`Delete ${title}`} onClick={() => setSure(true)}>Delete</button>;
  return (
    <Form action={deletePrice} quiet className="mt-2 border-l-[6px] border-stop bg-desk p-3 text-sm">
      <input type="hidden" name="id" value={id} />
      <p>Delete this price, and the file if you sent one? You cannot get it back.</p>
      <div className="mt-3 flex flex-wrap gap-3"><Submit look="stop" small busy="Deleting">Yes, delete it</Submit><button type="button" className="btn btn-sm btn-plain" onClick={() => setSure(false)}>Keep it</button></div>
      <FormMessage />
    </Form>
  );
}
