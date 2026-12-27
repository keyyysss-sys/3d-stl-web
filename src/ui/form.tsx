"use client";

import { createContext, startTransition, use, useActionState, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import type { State } from "@/server/action";
import { reach } from "./reach";

type Action = (prev: State, form: FormData) => Promise<State>;
export type Reply = State & { /** No answer came back. */ lost?: boolean; /** Nor to an earlier try, which may have arrived all the same. */ unsure?: boolean };
const Ctx = createContext<{ state: Reply; pending: boolean; /** Sending as soon as the files have arrived. */ held?: boolean }>({ state: {}, pending: false });
export const useForm = () => use(Ctx);

/**
 * A form that posts to a server action. It keeps what people typed when something is wrong or the connection drops,
 * moves focus to the first problem, and still works before scripts have loaded.
 */
export function Form({ action, children, className, clearWhenDone, onDone, onError, instant, quiet, ...rest }: { action: Action; children: ReactNode; clearWhenDone?: boolean; onDone?: (s: State) => void; onError?: (s: Reply) => void; /** Shows the outcome before the answer, for a small change that is easy to undo. It can be pressed again meanwhile. */ instant?: () => void; /** Leave messages to the caller. */ quiet?: boolean } & Omit<ComponentProps<"form">, "action" | "onSubmit" | "onError">) {
  // Until the scripts have loaded the browser posts the form to the action by itself, and `posted` is what came back.
  const [posted, post] = useActionState(action, {} as State);
  const [state, run, sending] = useActionState(async (prev: Reply, data: FormData): Promise<Reply> => {
    // So the server can tell a second try from a second order of the same thing.
    if (prev.unsure) data.set("again", "1");
    const now: Reply = await reach(() => action(prev, data));
    return { ...now, unsure: !now.at && (now.lost || prev.unsure) };
  }, posted);
  const pending = sending && !instant;
  const ref = useRef<HTMLFormElement>(null);
  const [held, hold] = useState<{ by: HTMLElement | null } | null>(null);
  const done = useRef({ onDone, onError });
  useEffect(() => { done.current = { onDone, onError }; });
  useEffect(() => {
    if (state.error) done.current.onError?.(state);
    if (state.error) (ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? ref.current?.querySelector<HTMLElement>("[data-form-error]"))?.focus();
    if (state.at) {
      if (clearWhenDone) ref.current?.reset();
      done.current.onDone?.(state);
    }
  }, [state, clearWhenDone]);
  // Someone pressed the button while a photo was still on its way. Send the form once it has arrived, unless it failed.
  useEffect(() => {
    if (!held) return;
    const t = setInterval(() => {
      const form = ref.current;
      if (!form || form.querySelector("[data-uploading]")) return;
      hold(null);
      if (!form.querySelector("[data-upload-failed]")) form.requestSubmit(held.by);
    }, 150);
    return () => clearInterval(t);
  }, [held]);
  return (
    <Ctx value={{ state, pending: pending || !!held, held: !!held }}>
      <form
        ref={ref} action={post} noValidate className={className} aria-busy={sending} {...rest}
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          const by = (e.nativeEvent as SubmitEvent).submitter;
          if (e.currentTarget.querySelector("[data-uploading]")) return hold({ by });
          const data = new FormData(e.currentTarget, by);
          startTransition(() => { instant?.(); run(data); });
        }}
      >
        {children}
        {!quiet && <FormMessage />}
      </form>
    </Ctx>
  );
}

const PROBLEM = "border-l-[6px] border-stop bg-stop-pale px-4 py-3 text-sm outline-none";
export function FormMessage({ className, plain }: { className?: string; /** What was done shows for itself, so only say it to people who cannot see it. */ plain?: boolean }) {
  const { state } = useForm();
  if (state.error) return <p data-form-error tabIndex={-1} role="alert" className={cx("mt-4", PROBLEM, className)}>{state.error}</p>;
  if (state.done) return <p role="status" className={plain ? "sr-only" : cx("mt-4 border-l-[6px] border-ink bg-desk px-4 py-3 text-sm", className)}>{state.done}</p>;
  return null;
}

/** What went wrong with something that is not a form. It takes the focus, so it is seen and read out wherever the page was. */
export function Problem({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return <p ref={ref} tabIndex={-1} role="alert" className={cx(PROBLEM, className)}>{children}</p>;
}

export function Submit({ children, busy, look = "go", small, className, ...rest }: { children: ReactNode; busy?: string; look?: "go" | "plain" | "quiet" | "stop"; small?: boolean } & ComponentProps<"button">) {
  const { pending, held } = useForm();
  return <button type="submit" aria-disabled={pending || undefined} className={cx(look === "quiet" ? "btn-quiet" : `btn btn-${look}`, small && look !== "quiet" && "btn-sm", className)} {...rest}>{held ? "Finishing the upload" : pending ? (busy ?? "One moment") : children}</button>;
}

type Shared = { label: ReactNode; name: string; hint?: ReactNode; optional?: boolean; className?: string; hideLabel?: boolean };

export function useField(name: string, hint: ReactNode) {
  const id = useId();
  const error = useForm().state.fields?.[name];
  return { id, error, described: { id, name, "aria-invalid": error ? true : undefined, "aria-describedby": cx(hint ? `${id}-hint` : null, error ? `${id}-error` : null) || undefined } };
}
function Shell({ id, label, hint, optional, error, className, hideLabel, children }: { id: string; error?: string; children: ReactNode } & Omit<Shared, "name">) {
  return (
    <div className={className}>
      <label htmlFor={id} className={cx("mb-1.5 block text-sm font-bold", hideLabel && "sr-only")}>{label}{optional && <span className="font-normal text-ash"> (optional)</span>}</label>
      {hint && <p id={`${id}-hint`} className="-mt-0.5 mb-2 text-sm text-ash">{hint}</p>}
      {children}
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-stop">{error}</p>}
    </div>
  );
}

export function TextField({ label, name, hint, optional, className, hideLabel, prefix, suffix, ...input }: Shared & { prefix?: string; suffix?: string } & Omit<ComponentProps<"input">, "name" | "prefix">) {
  const { id, error, described } = useField(name, hint);
  return (
    <Shell {...{ id, label, hint, optional, error, className, hideLabel }}>
      <div className="relative">
        {prefix && <span aria-hidden className="absolute inset-y-0 left-4 flex items-center text-ash">{prefix}</span>}
        <input className={cx("input", prefix && "pl-8", suffix && "pr-20")} {...described} {...input} />
        {suffix && <span aria-hidden className="absolute inset-y-0 right-4 flex items-center text-sm text-ash">{suffix}</span>}
      </div>
    </Shell>
  );
}
export const MoneyField = (p: Shared & { cents?: number | null } & Omit<ComponentProps<"input">, "name" | "prefix">) => {
  const { cents, ...rest } = p;
  return <TextField inputMode="decimal" prefix="$" {...("value" in rest ? {} : { defaultValue: cents === null || cents === undefined ? "" : (cents / 100).toFixed(cents % 100 ? 2 : 0) })} {...rest} />;
};
export function TextArea({ label, name, hint, optional, className, hideLabel, ...input }: Shared & Omit<ComponentProps<"textarea">, "name">) {
  const { id, error, described } = useField(name, hint);
  return <Shell {...{ id, label, hint, optional, error, className, hideLabel }}><textarea className="input" {...described} {...input} /></Shell>;
}
export function SelectField({ label, name, hint, optional, className, hideLabel, options, placeholder, ...input }: Shared & { options: { value: string; label: string; disabled?: boolean }[]; placeholder?: string } & Omit<ComponentProps<"select">, "name">) {
  const { id, error, described } = useField(name, hint);
  return (
    <Shell {...{ id, label, hint, optional, error, className, hideLabel }}>
      <select className="input" {...described} {...input}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </Shell>
  );
}
export function Tick({ label, name, hint, className, ...input }: { label: ReactNode; name: string; hint?: ReactNode; className?: string } & Omit<ComponentProps<"input">, "name" | "type">) {
  const { id, error, described } = useField(name, hint);
  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <input type="checkbox" className="tick" {...described} {...input} />
        <label htmlFor={id} className="pt-0.5 text-sm">{label}{hint && <span id={`${id}-hint`} className="block text-ash">{hint}</span>}</label>
      </div>
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-stop">{error}</p>}
    </div>
  );
}
/** Consent for one reminder. Never ticked in advance: the law wants the person to do it. */
export const RemindTick = () => <Tick name="remind" label="Email me once if I do not finish" className="-mt-1" />;
/** A set of ticks or a set of radios that share a name. */
export function Choices({ legend, name, hint, options, type = "radio", defaultValue, className, columns, optional }: { legend: ReactNode; name: string; hint?: ReactNode; options: { value: string; label: ReactNode; note?: ReactNode; disabled?: boolean }[]; type?: "radio" | "checkbox"; defaultValue?: string | string[]; className?: string; columns?: string; optional?: boolean }) {
  const { id, error } = useField(name, hint);
  const picked = Array.isArray(defaultValue) ? defaultValue : defaultValue ? [defaultValue] : [];
  return (
    <fieldset className={className} aria-describedby={cx(hint ? `${id}-hint` : null, error ? `${id}-error` : null) || undefined}>
      <legend className="mb-1.5 text-sm font-bold">{legend}{optional && <span className="font-normal text-ash"> (optional)</span>}</legend>
      {hint && <p id={`${id}-hint`} className="-mt-0.5 mb-2 text-sm text-ash">{hint}</p>}
      <div className={cx("grid gap-2", columns)}>
        {options.map((o) => (
          <label key={o.value} className="choice cursor-pointer items-start gap-3 px-4 py-3 text-sm">
            <input type={type} name={name} value={o.value} defaultChecked={picked.includes(o.value)} disabled={o.disabled} className="tick" />
            <span className="pt-0.5"><b className="font-bold">{o.label}</b>{o.note && <span className="block text-ash">{o.note}</span>}</span>
          </label>
        ))}
      </div>
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-stop">{error}</p>}
    </fieldset>
  );
}
