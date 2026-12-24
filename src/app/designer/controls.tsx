"use client";

import { pauseDesigner, submitForReview } from "@/app/actions/designing";
import { Form, FormMessage, Submit } from "@/ui/form";

export function PauseStudio({ paused }: { paused: boolean }) {
  return <Form action={pauseDesigner} quiet className="contents"><input type="hidden" name="paused" value={paused ? "0" : "1"} /><Submit look="plain" small busy={paused ? "Opening" : "Pausing"}>{paused ? "Take briefs again" : "Pause new briefs"}</Submit><FormMessage className="mt-0 w-full" /></Form>;
}
export function SendForReview({ disabled }: { disabled?: boolean }) {
  return <Form action={submitForReview}><Submit disabled={disabled} busy="Sending">Send for checking</Submit></Form>;
}
