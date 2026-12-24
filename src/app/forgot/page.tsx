import type { Metadata } from "next";
import Link from "next/link";
import { askReset } from "@/app/actions/auth";
import { Form, Submit, TextField } from "@/ui/form";
import { Gate } from "@/ui/gate";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <Gate title="Reset your password">
      <p className="mt-3">Tell us the email you signed up with and we will write you a link to choose a new one.</p>
      <Form action={askReset} className="mt-6 grid gap-4">
        <TextField label="Email" name="email" type="email" autoComplete="email" />
        <Submit className="mt-1 w-full" busy="Writing it">Get a link</Submit>
      </Form>
      <p className="mt-6 text-sm"><Link className="link" href="/sign-in">Back to signing in</Link></p>
    </Gate>
  );
}
