"use client";

import Form from "next/form";
import type { ReactNode } from "react";

/** Filters apply as soon as they change. The button is only needed when scripts are off. */
export function FilterForm({ action, children, className }: { action: string; children: ReactNode; className?: string }) {
  return (
    <Form action={action} scroll={false} className={className} onChange={(e) => (e.target as HTMLElement).tagName === "SELECT" && e.currentTarget.requestSubmit()}>
      {children}
      <noscript><button className="btn btn-sm btn-plain">Apply</button></noscript>
    </Form>
  );
}
export function Filter({ label, name, value, options, all }: { label: string; name: string; value: string | null; all: string; options: { value: string; label: string }[] }) {
  return (
    <label className="block text-sm"><span className="mb-1.5 block font-bold">{label}</span>
      <select key={value ?? ""} name={name} defaultValue={value ?? ""} className="input input-sm"><option value="">{all}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </label>
  );
}
