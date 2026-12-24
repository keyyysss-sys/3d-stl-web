"use client";

import { reportThis } from "@/app/actions/orders";
import { Form, Submit, TextArea } from "./form";

/** A way to flag a listing or a review. It goes to a person, not a counter. */
export function ReportForm({ kind, id, className }: { kind: "design" | "review"; id: string; className?: string }) {
  return (
    <details className={className}>
      <summary className="link w-fit cursor-pointer text-sm text-ash">Report this {kind}</summary>
      <Form action={reportThis} clearWhenDone className="mt-4 max-w-md">
        <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
        <TextArea label="What is wrong with it?" name="reason" hint={kind === "design" ? "For example, it is your work, it is unsafe, or it should not be sold." : undefined} maxLength={1000} rows={3} />
        <Submit look="plain" small busy="Sending" className="mt-3">Send report</Submit>
      </Form>
    </details>
  );
}
