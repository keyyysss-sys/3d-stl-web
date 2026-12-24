"use client";

import { useState } from "react";
import { addService, deleteService } from "@/app/actions/designing";
import { count, moneyShort } from "@/lib/format";
import { Choices, Form, FormMessage, MoneyField, Submit, TextArea, TextField } from "@/ui/form";

export type Service = { id: string; title: string; description: string; pricing: "fixed" | "hourly"; priceCents: number; deliveryDays: number };

function ServiceForm({ s, onDone, look }: { s?: Service; onDone: () => void; look: "go" | "plain" }) {
  return (
    <Form action={addService} clearWhenDone onDone={(x) => { if (!x.error) onDone(); }} className="grid gap-5">
      {s && <input type="hidden" name="id" value={s.id} />}
      <TextField label="What is it called?" name="title" defaultValue={s?.title} maxLength={80} placeholder="e.g. Redraw a broken part from photos" />
      <Choices legend="How do you charge for it?" name="pricing" columns="grid-cols-2" defaultValue={s?.pricing ?? "fixed"} options={[{ value: "fixed", label: "Fixed price" }, { value: "hourly", label: "By the hour" }]} />
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <MoneyField label="Price" name="priceCents" cents={s?.priceCents} hint="For the job, or for each hour." />
        <TextField label="Days to finish" name="deliveryDays" inputMode="numeric" defaultValue={s?.deliveryDays} maxLength={3} hint="For a typical one." />
      </div>
      <TextArea label="What is included" name="description" rows={4} maxLength={600} defaultValue={s?.description} hint="Which files they get, how many changes, and what you need from them to start." />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2"><Submit look={look} busy="Saving">{s ? "Save this service" : "Add this service"}</Submit>{s && <button type="button" className="btn-quiet text-sm" onClick={onDone}>Leave it as it was</button>}</div>
    </Form>
  );
}

/** The services on a designer's page, edited where they are listed. */
export function Services({ list, first }: { list: Service[]; /** Only the set-up pages lead with this form. */ first?: boolean }) {
  const [open, setOpen] = useState<string | null>(list.length ? null : "new");
  return (
    <div>
      {list.length > 0 && (
        <ul className="border-t-2 border-ink">
          {list.map((s) => (
            <li key={s.id} className="border-b border-line py-4">
              {open === s.id ? <div className="py-2"><ServiceForm s={s} look="plain" onDone={() => setOpen(null)} /></div> : (
                <div className="grid grid-cols-[1fr_auto] gap-x-8 gap-y-1">
                  <h3 className="text-lg">{s.title}</h3>
                  <p className="figures text-right text-lg font-bold">{moneyShort(s.priceCents)}{s.pricing === "hourly" && <span className="text-sm font-normal text-ash"> an hour</span>}</p>
                  <p className="max-w-prose text-sm text-ash">{s.description}</p><p className="figures text-right text-sm text-ash">{count(s.deliveryDays, "day")}</p>
                  <div className="col-span-2 flex items-center gap-x-6">
                    <button type="button" className="btn-quiet text-sm" onClick={() => setOpen(s.id)}>Edit<span className="sr-only"> {s.title}</span></button>
                    <Form action={deleteService} quiet><input type="hidden" name="id" value={s.id} /><Submit look="quiet" className="text-sm" busy="Removing" onClick={(e) => { if (!confirm(`Remove ${s.title}?`)) e.preventDefault(); }}>Remove<span className="sr-only"> {s.title}</span></Submit><FormMessage /></Form>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {open === "new"
        ? <div className={list.length ? "mt-7 bg-road p-5 sm:p-7" : ""}>{list.length > 0 && <h3 className="mb-5 text-lg">Another service</h3>}<ServiceForm key={list.length} look={first && !list.length ? "go" : "plain"} onDone={() => setOpen(null)} />{list.length > 0 && <button type="button" className="btn-quiet mt-1 text-sm" onClick={() => setOpen(null)}>Not now</button>}</div>
        : <button type="button" className="btn btn-sm btn-plain mt-5" onClick={() => setOpen("new")}>Add a service</button>}
    </div>
  );
}
