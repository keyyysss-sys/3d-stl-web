"use client";

import { usePathname } from "next/navigation";
import { toggleSave } from "@/app/actions/shop";
import { Form, FormMessage, Submit } from "./form";

export function SaveButton({ kind, id, saved, className, remove = "Saved. Remove it" }: { kind: "design" | "designer" | "printer"; id: string; saved: boolean; className?: string; remove?: string }) {
  const back = usePathname();
  return (
    <Form action={toggleSave} quiet className={className}>
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
      <Submit look="quiet" busy={saved ? "Removing" : "Saving"} aria-pressed={saved}>{saved ? remove : "Save for later"}</Submit>
      <span className="sr-only"><FormMessage /></span>
    </Form>
  );
}
