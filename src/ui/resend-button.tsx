"use client";

import { resendConfirmation } from "@/app/actions/auth";
import { Form, Submit } from "./form";

export function ResendButton() {
  return <Form action={resendConfirmation} className="mt-3"><Submit look="plain" small busy="Sending">Send the email again</Submit></Form>;
}
