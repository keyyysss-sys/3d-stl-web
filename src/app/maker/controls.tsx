"use client";

import { pauseMaker, setPrinter, submitForReview } from "@/app/actions/making";
import { Form, FormMessage, Submit } from "@/ui/form";

export function PauseShop({ paused }: { paused: boolean }) {
  return <Form action={pauseMaker} quiet className="contents"><input type="hidden" name="paused" value={paused ? "0" : "1"} /><Submit look="plain" small busy={paused ? "Opening" : "Pausing"}>{paused ? "Take work again" : "Pause new work"}</Submit><FormMessage className="mt-0 w-full" /></Form>;
}
export function PrinterSwitch({ id, status, name }: { id: string; status: "active" | "paused" | "retired"; name: string }) {
  return (
    <Form action={setPrinter} quiet>
      <input type="hidden" name="printerId" value={id} />
      <div className="flex flex-wrap items-center gap-x-5">
        <Submit look="plain" small name="status" value={status === "paused" ? "active" : "paused"}>{status === "paused" ? "Take work again" : "Pause"}</Submit>
        <Submit look="quiet" className="text-sm" name="status" value="retired" onClick={(e) => { if (!confirm(`Remove ${name}? Finished jobs stay on record.`)) e.preventDefault(); }}>Remove</Submit>
      </div>
      <FormMessage />
    </Form>
  );
}
export function SendForReview({ disabled, label = "Send for checking" }: { disabled?: boolean; label?: string }) {
  return <Form action={submitForReview}><Submit disabled={disabled} busy="Sending">{label}</Submit></Form>;
}
