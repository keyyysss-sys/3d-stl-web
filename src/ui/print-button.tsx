"use client";

import { printDesign } from "@/app/actions/shop";
import { Form, FormMessage, Submit } from "./form";

/** One press from a design to its full price. */
export function PrintButton({ designId, children = "Print this design", look = "go", small, className }: { designId: string; children?: string; look?: "go" | "plain"; small?: boolean; className?: string }) {
  return (
    <Form action={printDesign} quiet className={className}>
      <input type="hidden" name="designId" value={designId} />
      <Submit look={look} small={small} busy="Pricing" className={small ? undefined : "w-full"}>{children}</Submit>
      <FormMessage />
    </Form>
  );
}
