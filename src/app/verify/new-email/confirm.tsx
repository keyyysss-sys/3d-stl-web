"use client";

import { takeNewEmail } from "@/app/actions/auth";
import { Form, FormMessage, Submit } from "@/ui/form";

export function UseNewEmail({ token }: { token: string }) {
  return <Form action={takeNewEmail} quiet className="mt-6"><input type="hidden" name="token" value={token} /><Submit busy="Changing it">Use this email</Submit><FormMessage /></Form>;
}
