"use client";

import Image from "next/image";
import { useState } from "react";
import { addWork, deleteWork } from "@/app/actions/designing";
import { FilesField } from "@/ui/drop";
import { Form, FormMessage, Submit, TextArea, TextField } from "@/ui/form";

export type Piece = { id: string; title: string; description: string; image: string | null; externalUrl: string | null };

/** Pictures and links that show what someone can do. */
export function Portfolio({ list, first }: { list: Piece[]; first?: boolean }) {
  const [open, setOpen] = useState(!list.length);
  return (
    <div>
      {list.length > 0 && (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3">
          {list.map((w) => (
            <li key={w.id}>
              <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-picture bg-road px-3 text-center text-sm break-words text-ash">{w.image ? <Image src={w.image} alt="" fill sizes="(min-width: 40rem) 16rem, 50vw" className="object-cover" /> : w.externalUrl ? new URL(w.externalUrl).hostname.replace(/^www\./, "") : null}</div>
              <h3 className="mt-2.5 text-base leading-tight">{w.title}</h3>
              {w.externalUrl && <a className="link text-sm" href={w.externalUrl} rel="nofollow noreferrer ugc">See it there<span className="sr-only">, {w.title}</span></a>}
              <Form action={deleteWork} quiet><input type="hidden" name="id" value={w.id} /><Submit look="quiet" className="text-sm" busy="Removing" onClick={(e) => { if (!confirm(`Remove ${w.title}?`)) e.preventDefault(); }}>Remove<span className="sr-only"> {w.title}</span></Submit><FormMessage /></Form>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <div className={list.length ? "mt-8 bg-road p-5 sm:p-7" : ""}>
          <Form key={list.length} action={addWork} clearWhenDone onDone={(s) => { if (!s.error) setOpen(false); }} className="grid gap-5">
            <FilesField label="Picture" name="imageFileId" purpose="portfolio" one hint="A photo or render you made. JPEG, PNG or WebP, at least 1200 pixels wide looks best." />
            <TextField label="What is it?" name="title" maxLength={80} placeholder="e.g. Replacement dishwasher wheel" />
            <TextArea label="Anything worth knowing" name="description" optional rows={2} maxLength={400} hint="The problem it solved, or how it was made." />
            <TextField label="Link to it elsewhere" name="externalUrl" optional type="url" inputMode="url" maxLength={300} placeholder="https://" hint="You can add a link without a picture." />
            <div className="flex flex-wrap items-center gap-x-6"><Submit look={first && !list.length ? "go" : "plain"} busy="Adding">Add this piece</Submit>{list.length > 0 && <button type="button" className="btn-quiet text-sm" onClick={() => setOpen(false)}>Not now</button>}</div>
          </Form>
        </div>
      ) : <button type="button" className="btn btn-sm btn-plain mt-7" onClick={() => setOpen(true)}>Add a piece of work</button>}
    </div>
  );
}
