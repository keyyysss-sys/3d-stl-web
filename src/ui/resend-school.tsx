"use client";

import { askSchool } from "@/app/actions/designing";
import { Form, FormMessage, Submit } from "./form";

export function ResendSchool() {
  return <Form action={askSchool} quiet className="mt-2"><Submit look="quiet" className="text-sm" busy="Sending">Send me a new link</Submit><FormMessage /></Form>;
}
