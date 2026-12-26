"use client";

import type { ReactNode } from "react";
import { setUpPayouts } from "@/app/actions/making";
import { Form, FormMessage, Submit } from "./form";

export function PayoutButton({ page, look = "go", children }: { page: "maker" | "designer" | "sell" | "offer"; look?: "go" | "quiet"; children: ReactNode }) {
  return <Form action={setUpPayouts} quiet><input type="hidden" name="page" value={page} /><Submit look={look} className={look === "quiet" ? "text-sm" : "max-sm:w-full"} busy="Opening">{children}</Submit><FormMessage /></Form>;
}
