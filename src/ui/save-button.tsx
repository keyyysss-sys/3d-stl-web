"use client";

import { useOptimistic } from "react";
import { toggleSave } from "@/app/actions/shop";
import { Form, FormMessage, Submit } from "./form";

/** Changes as soon as it is pressed, and changes back with a reason if that did not work. It only says "Saved" once that is true: whoever leaves the page before may lose it. */
export function SaveButton({ kind, id, saved, className, remove = "Saved. Remove it" }: { kind: "design" | "designer" | "printer"; id: string; saved: boolean; className?: string; remove?: string }) {
  const [on, show] = useOptimistic(saved);
  return (
    <Form action={toggleSave} quiet instant={() => show(!on)} className={className}>
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="on" value={on ? "0" : "1"} />
      <Submit look="quiet" aria-pressed={on}>{on !== saved ? (on ? "Saving" : "Removing") : on ? remove : "Save for later"}</Submit>
      <FormMessage plain />
    </Form>
  );
}
