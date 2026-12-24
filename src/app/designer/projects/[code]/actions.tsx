"use client";

import { useState } from "react";
import { deliverFiles, handBack } from "@/app/actions/designing";
import { FilesField } from "@/ui/drop";
import { Form, Submit, TextArea } from "@/ui/form";

export function Deliver({ code, customer, again }: { code: string; customer: string; again: boolean }) {
  const [files, setFiles] = useState<{ filename: string }[]>([]);
  const printable = files.some((f) => /\.(stl|3mf|obj|step|stp)$/i.test(f.filename));
  return (
    <Form action={deliverFiles} className="grid max-w-xl gap-5">
      <input type="hidden" name="code" value={code} />
      <FilesField label="Files" purpose="delivery" onChange={setFiles} hint="At least one STL, 3MF, OBJ or STEP. Add PDFs, DXFs or a ZIP of source files if your quote promised them." />
      {files.length > 0 && !printable && <p className="-mt-2 text-sm font-bold">None of these can be printed yet. Add an STL, 3MF, OBJ or STEP.</p>}
      <TextArea label={`Note to ${customer}`} name="note" optional rows={4} maxLength={2000} hint={again ? "What you changed, and anything to check." : "What to check first, which way up to print it, anything you had to guess."} />
      <div><Submit disabled={!printable} className="max-sm:w-full" busy="Sending">Send to {customer}</Submit></div>
    </Form>
  );
}

export function HandBack({ code, customer, paid }: { code: string; customer: string; paid: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-quiet text-sm" onClick={() => setOpen(true)}>I cannot finish this</button>;
  return (
    <Form action={handBack} className="border-l-[6px] border-ink bg-road p-4">
      <input type="hidden" name="code" value={code} />
      <TextArea label="What happened?" name="reason" rows={3} maxLength={600} hint={`${customer} gets all ${paid} back and reads this. You are not paid.`} />
      <div className="mt-4 flex flex-wrap gap-4"><Submit look="stop" small busy="Handing it back">Hand it back</Submit><button type="button" className="btn-quiet text-sm" onClick={() => setOpen(false)}>Keep it</button></div>
    </Form>
  );
}
