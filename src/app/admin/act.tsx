"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import type { State } from "@/server/action";
import { Form, FormMessage, MoneyField, SelectField, Submit, TextArea, TextField, Tick } from "@/ui/form";

export type ActField =
  | { kind: "note"; name: string; label: string; hint?: string; optional?: boolean }
  | { kind: "money"; name: string; label: string; cents: number; hint?: string }
  | { kind: "number"; name: string; label: string; value?: number | null; unit?: string; hint?: string }
  | { kind: "tick"; name: string; label: string; hint?: string }
  | { kind: "pick"; name: string; label: string; value: string; options: { value: string; label: string }[]; hint?: string };

type Props = { action: (prev: State, form: FormData) => Promise<State>; send: Record<string, string>; label: string; busy?: string; look?: "go" | "plain" | "quiet"; fields?: ActField[]; ask?: string; yes?: string; danger?: boolean };

/** One staff action. When it needs a reason or an amount, the button opens a short form in place. */
export function Act({ action, send, label, busy, look = "plain", fields, ask, yes, danger }: Props) {
  const [open, setOpen] = useState(false);
  const hidden = Object.entries(send).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  if (!fields && !ask) return <Form action={action} quiet className="contents">{hidden}<Submit look={look} small busy={busy}>{label}</Submit><FormMessage className="mt-0 basis-full" /></Form>;
  if (!open) return <button type="button" className={cx(look === "quiet" ? "btn-quiet text-sm" : `btn btn-sm btn-${look}`)} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="basis-full"><Form action={action} quiet className="max-w-xl border-l-[6px] border-ink bg-desk p-4 text-sm" onDone={() => setOpen(false)}>
      {hidden}
      {ask && <p className="mb-3 font-bold">{ask}</p>}
      <div className="grid gap-4">
        {fields?.map((f) => {
          if (f.kind === "note") return <TextArea key={f.name} name={f.name} label={f.label} hint={f.hint} optional={f.optional} rows={3} maxLength={1000} />;
          if (f.kind === "money") return <MoneyField key={f.name} name={f.name} label={f.label} hint={f.hint} cents={f.cents} />;
          if (f.kind === "number") return <TextField key={f.name} name={f.name} label={f.label} hint={f.hint} type="number" inputMode="numeric" defaultValue={f.value ?? ""} suffix={f.unit} className="[&_input]:max-w-48" />;
          if (f.kind === "tick") return <Tick key={f.name} name={f.name} label={f.label} hint={f.hint} />;
          return <SelectField key={f.name} name={f.name} label={f.label} hint={f.hint} defaultValue={f.value} options={f.options} />;
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Submit look={danger ? "stop" : "plain"} small busy={busy}>{yes ?? label}</Submit>
        <button type="button" className="btn-quiet" onClick={() => setOpen(false)}>Never mind</button>
      </div>
      <FormMessage />
    </Form></div>
  );
}
