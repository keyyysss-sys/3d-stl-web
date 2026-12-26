"use client";

import { useEffect, useRef } from "react";
import { confirmEmail } from "@/app/actions/auth";
import { Form, Submit } from "@/ui/form";

/** Confirms by itself. The button is there for when scripts are slow or blocked. */
export function ConfirmForm({ token }: { token: string }) {
  const box = useRef<HTMLDivElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    box.current?.closest("form")?.requestSubmit();
  }, []);
  return (
    <Form action={confirmEmail} className="mt-5">
      <div ref={box}><input type="hidden" name="token" value={token} /></div>
      <Submit className="w-full" busy="Confirming">Confirm my email</Submit>
    </Form>
  );
}
