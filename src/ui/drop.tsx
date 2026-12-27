"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { quoteUpload } from "@/app/actions/shop";
import { cx } from "@/lib/cx";
import { fileSize } from "@/lib/format";
import { useForm } from "./form";
import { reach } from "./reach";
import { uploadFile, UploadError, type Purpose, type Uploaded } from "./upload";

export const MODEL_TYPES = ".stl,.3mf,.obj,.step,.stp";
/** Room for something that is not there yet. */
const SPACE = "grid place-items-center rounded-control border-[3px] border-dashed border-print p-5 text-center transition-colors", PAPER = "lying w-full max-w-xl rounded-picture bg-paper p-7 text-left text-ink";

/** A file picker that also notices a file chosen before the page's scripts had loaded, which happens on a slow phone. */
function Picker({ take, ...rest }: { take: (files: File[]) => void } & Omit<ComponentProps<"input">, "type" | "onChange">) {
  const box = useRef<HTMLInputElement>(null);
  const latest = useRef(take);
  useEffect(() => { latest.current = take; });
  const go = (el: HTMLInputElement | null) => {
    const files = [...(el?.files ?? [])];
    if (el) el.value = "";
    if (files.length) latest.current(files);
  };
  useEffect(() => go(box.current), []);
  return <input ref={box} type="file" className="sr-only" {...rest} onChange={(e) => go(e.target)} />;
}

/** Upload a model, then go straight to its price. Shared by the homepage, the header and the upload page. */
export function useModelUpload(wanted?: { printerId: string; slug: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ step: "idle" } | { step: "sending"; name: string; part: number } | { step: "pricing"; name: string } | { step: "failed"; message: string }>({ step: "idle" });
  const send = async (file: File | undefined) => {
    if (!file) return;
    setState({ step: "sending", name: file.name, part: 0 });
    try {
      const { id } = await uploadFile(file, "model", (part) => setState({ step: "sending", name: file.name, part }));
      setState({ step: "pricing", name: file.name });
      const r = await reach(() => quoteUpload(id, wanted));
      if ("error" in r) throw new UploadError(r.error);
      router.push(r.url);
      setTimeout(() => setState({ step: "idle" }), 4000);
    } catch (e) {
      setState({ step: "failed", message: e instanceof UploadError ? e.message : "The upload did not work. Please try again." });
    }
  };
  return { state, send, busy: state.step === "sending" || state.step === "pricing" };
}

export function UploadState({ state }: { state: ReturnType<typeof useModelUpload>["state"] }) {
  if (state.step === "idle") return null;
  if (state.step === "failed") return <p role="alert" className="text-sm font-bold text-stop">{state.message}</p>;
  return (
    <div role="status" className="grid gap-2 text-sm">
      {state.step === "sending"
        ? <><progress value={state.part} max={1} aria-label="Upload progress" className="h-2 w-full appearance-none overflow-hidden rounded-xs bg-line [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-ink" /><span className="figures">Uploading {state.name}, {Math.round(state.part * 100)}%</span></>
        : <><div className="working" /><span>Opening your price</span></>}
    </div>
  );
}

/** A button or a row that opens the file picker directly. */
export function UploadButton({ children, className, idleOnly, with: wanted }: { children: ReactNode; className?: string; idleOnly?: ReactNode; /** Ask for this maker first. */ with?: { printerId: string; slug: string } }) {
  const { state, send, busy } = useModelUpload(wanted);
  const id = useId();
  return (
    <>
      <label htmlFor={id} className={cx(className, "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-ink", busy && "pointer-events-none")}>
        <Picker id={id} accept={MODEL_TYPES} disabled={busy} take={([f]) => send(f)} />
        {children}
      </label>
      {state.step === "idle" ? idleOnly : <div className="pb-4"><UploadState state={state} /></div>}
    </>
  );
}

/** The last square in a list of designs: room for one of your own. */
export function UploadTile() {
  return (
    <UploadButton className="mat block aspect-square cursor-pointer p-3 pt-6 pl-6">
      <span className={cx(SPACE, "h-full hover:border-solid")}><span className="rounded-control bg-mat p-2"><span className="block text-lg leading-tight font-extrabold tracking-tight">Your own file</span><span className="mt-1 block text-sm text-print">STL, 3MF, OBJ or STEP</span></span></span>
    </UploadButton>
  );
}

/** Dropping a model anywhere on the page starts a quote. */
export function DropAnywhere() {
  const { state, send, busy } = useModelUpload();
  const [over, setOver] = useState(false);
  const latest = useRef(send);
  useEffect(() => { latest.current = send; });
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const enter = (e: DragEvent) => { if (files(e)) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const hold = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      depth = 0;
      setOver(false);
      // A drop zone under the pointer deals with its own files.
      if (e.defaultPrevented) return;
      e.preventDefault();
      latest.current(e.dataTransfer?.files[0]);
    };
    addEventListener("dragenter", enter); addEventListener("dragleave", leave); addEventListener("dragover", hold); addEventListener("drop", drop);
    return () => { removeEventListener("dragenter", enter); removeEventListener("dragleave", leave); removeEventListener("dragover", hold); removeEventListener("drop", drop); };
  }, []);
  if (!over && !busy && state.step !== "failed") return null;
  return (
    <div className={cx("mat on-dark fixed! inset-0 z-50 rounded-none! p-5 pt-8 pl-8", over && "pointer-events-none")}>
      <div className={cx(SPACE, "h-full")}>
        {over
          ? <div className="bg-mat px-6 py-4"><p className="text-3xl font-extrabold tracking-tight">Drop it to get a price</p><p className="mt-3 text-lg text-print">STL, 3MF, OBJ or STEP</p></div>
          : <div className={PAPER}><UploadState state={state} />{state.step === "failed" && <button type="button" className="btn btn-plain mt-5" onClick={() => location.reload()}>Close</button>}</div>}
      </div>
    </div>
  );
}

/** The big target on the upload page: a space marked out on the mat, the size of nothing in particular. */
export function ModelDrop({ most, children }: { /** The largest file in MB. Left out until it is known. */ most?: number; children?: ReactNode }) {
  const { state, send, busy } = useModelUpload();
  const [over, setOver] = useState(false);
  const id = useId(), failed = state.step === "failed";
  const choose = (
    <label htmlFor={id} className="btn btn-go mt-6 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-current">
      <Picker id={id} accept={MODEL_TYPES} take={([f]) => send(f)} />
      Choose a file
    </label>
  );
  return (
    <div
      className="mat on-dark p-4 pt-7 pl-7 sm:p-8 sm:pt-10 sm:pl-10"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files[0]); }}
    >
      <div className={cx(SPACE, "min-h-72 sm:p-10 md:min-h-[25rem]", over && "border-solid border-go!")}>
        {busy || failed ? <div className={PAPER}><UploadState state={state} />{failed && choose}</div> : (
          <div className="max-w-md rounded-control bg-mat px-4 py-3">
            <p className="text-2xl font-extrabold tracking-tight"><span className="pointer-coarse:hidden">Drop your 3D file here</span><span className="hidden pointer-coarse:inline">Send your 3D file</span></p>
            <p className="mt-2 text-print">STL, 3MF, OBJ or STEP{most && `, up to ${most} MB`}</p>
            {choose}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** Several files for a form: photos on a brief, attachments on a message, finished designs. */
export function FilesField({ name = "fileIds", label, hint, purpose, accept, max = 10, optional, one, onChange, className }: { name?: string; label: ReactNode; hint?: ReactNode; purpose: Purpose; accept?: string; max?: number; optional?: boolean; one?: boolean; onChange?: (files: Uploaded[]) => void; className?: string }) {
  const id = useId();
  const [done, setDone] = useState<Uploaded[]>([]);
  const [busy, setBusy] = useState<Record<string, number>>({});
  const [failed, setError] = useState("");
  const asked = useForm().state.fields?.[name], error = failed || (!done.length && !Object.keys(busy).length ? asked : "");
  const told = useRef(onChange);
  useEffect(() => { told.current = onChange; });
  useEffect(() => told.current?.(done), [done]);
  const add = async (list: File[]) => {
    setError("");
    const files = list.slice(0, one ? 1 : Math.max(0, max - done.length));
    await Promise.all(files.map(async (f) => {
      const key = `${f.name}:${f.size}`;
      setBusy((b) => ({ ...b, [key]: 0 }));
      try {
        const up = await uploadFile(f, purpose, (p) => setBusy((b) => ({ ...b, [key]: p })));
        setDone((d) => (one ? [up] : [...d, up]));
      } catch (e) {
        setError(`${f.name}: ${e instanceof UploadError ? e.message : "The upload did not work."}`);
      }
      setBusy(({ [key]: _gone, ...rest }) => rest);
    }));
  };
  const images = purpose === "photo" || purpose === "portfolio";
  return (
    <div className={className} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add([...e.dataTransfer.files]); }}>
      <p className="mb-1.5 text-sm font-bold" id={`${id}-l`}>{label}{optional && <span className="font-normal text-ash"> (optional)</span>}</p>
      {hint && <p className="-mt-0.5 mb-2 text-sm text-ash">{hint}</p>}
      <div className="flex flex-wrap items-stretch gap-3">
        {done.map((f) => (
          <div key={f.id} className={cx("relative", images ? "size-28" : "flex items-center gap-3 rounded-control border-[1.5px] border-ash py-2 pr-2 pl-4 text-sm")}>
            <input type="hidden" name={name} value={f.id} />
            {/* eslint-disable-next-line @next/next/no-img-element -- private file, served with the visitor's cookie */}
            {images ? <img src={`/api/files/${f.id}`} alt={f.filename} className="size-full rounded-picture object-cover" /> : <span className="max-w-52 truncate">{f.filename} <span className="text-ash">{fileSize(f.bytes)}</span></span>}
            <button type="button" onClick={() => setDone((d) => d.filter((x) => x.id !== f.id))} className={cx("grid size-8 place-items-center rounded-control bg-ink text-lg leading-none text-paper", images && "absolute top-1.5 right-1.5")} aria-label={`Remove ${f.filename}`}>×</button>
          </div>
        ))}
        {Object.entries(busy).map(([k, p]) => <div key={k} data-uploading role="status" className={cx("grid content-center gap-2 rounded-control bg-desk px-4 text-sm", images ? "size-28" : "min-h-12")}>{Math.round(p * 100)}%<div className="working" /></div>)}
        {(one ? !done.length : done.length < max) && (
          <label htmlFor={id} className={cx("grid place-items-center rounded-control border-2 border-dashed border-ash px-4 text-center text-sm font-bold hover:border-ink hover:bg-desk has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink", images ? "size-28" : "min-h-13", error && "border-stop!")}>
            <Picker id={id} multiple={!one} accept={accept ?? (images ? "image/*" : undefined)} aria-labelledby={`${id}-l`} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-e` : undefined} take={add} />
            {images ? (one ? "Add a photo" : "Add photos") : one ? "Choose a file" : "Add files"}
          </label>
        )}
      </div>
      {error && <p id={`${id}-e`} data-upload-failed={failed ? "" : undefined} role="alert" className="mt-2 text-sm font-bold text-stop">{error}</p>}
    </div>
  );
}
