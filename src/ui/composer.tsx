"use client";

import { useState } from "react";
import { send } from "@/app/actions/orders";
import { FilesField } from "./drop";
import { Form, Submit, TextArea } from "./form";

export function Composer({ threadId, to }: { threadId: string; to: string }) {
  const [files, setFiles] = useState(false);
  return (
    <Form action={send} clearWhenDone className="mt-6 max-w-[38rem]">
      <input type="hidden" name="threadId" value={threadId} />
      <TextArea label={`Message ${to}`} name="body" rows={3} maxLength={5000} />
      {files && <FilesField className="mt-3" label="Files" purpose="attachment" max={6} />}
      <div className="mt-3 flex flex-wrap items-center gap-5"><Submit look="plain" small busy="Sending">Send message</Submit>{!files && <button type="button" className="btn-quiet text-sm" onClick={() => setFiles(true)}>Add photos or files</button>}</div>
    </Form>
  );
}
