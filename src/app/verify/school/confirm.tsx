"use client";

import { confirmStudent } from "@/app/actions/designing";
import { Form, FormMessage, Submit } from "@/ui/form";

export function ConfirmSchool({ token }: { token: string }) {
  return <Form action={confirmStudent} quiet className="mt-6"><input type="hidden" name="token" value={token} /><Submit busy="Confirming">Yes, I study there</Submit><FormMessage /></Form>;
}
