"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { approve, askSomeoneElse, closeBrief, hire, invite, requestChanges } from "@/app/actions/briefs";
import { printProject } from "@/app/actions/shop";
import { cx } from "@/lib/cx";
import { count, moneyShort } from "@/lib/format";
import { DemoTag, Rating, Studies } from "@/ui/bits";
import { Form, FormMessage, Submit, TextArea, TextField } from "@/ui/form";
import { Into, NameStrip } from "@/ui/name-tag";

export type Option = { id: string; slug: string; name: string; headline: string; place: string; free: string; from: number; isDemo: boolean; ratingSum: number; ratingCount: number; fits: boolean; pictures: string[]; student: { course: string; school: string } | null; into: string[]; mat: string };

/** Tick the people you want to hear from. Those who do this kind of work come first, and students first among them. */
export function ChooseDesigners({ code, options, room, nobody }: { code: string; options: Option[]; room: number; /** The kind of work, when no designer lists it. */ nobody: string | null }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [all, setAll] = useState(!options.some((o) => o.fits));
  const shown = all ? options : options.filter((o) => o.fits);
  const full = picked.length >= room;
  return (
    <Form action={invite} quiet>
      <input type="hidden" name="code" value={code} />
      <ul className="border-t-2 border-ink">
        {shown.map((o) => {
          const on = picked.includes(o.id);
          return (
            <li key={o.id} className={cx("border-b border-line", on && "bg-desk")}>
              <div className="grid grid-cols-[auto_1fr] items-start gap-x-4 gap-y-3 py-4 pr-3 pl-1 sm:grid-cols-[auto_minmax(0,1fr)_16rem]">
                <input id={`d-${o.id}`} type="checkbox" name="designerIds" value={o.id} className="tick mt-1" checked={on} disabled={!on && full} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))} />
                <div className="min-w-0">
                  <label htmlFor={`d-${o.id}`} className="cursor-pointer"><NameStrip name={o.name} mat={o.mat} /></label>
                  <p className="mt-1.5 text-sm"><Into ids={o.into} /> {o.isDemo && <DemoTag />}</p>
                  <p className="mt-1 font-text text-lg leading-snug">{o.headline}</p>
                  {o.student && <p className="mt-1 text-sm"><Studies s={o.student} /></p>}
                  <p className="mt-1 text-sm text-ash">{o.place}. {o.free}. Projects from {moneyShort(o.from)}. <Rating sum={o.ratingSum} count={o.ratingCount} />. <Link href={`/designers/${o.slug}`} target="_blank" className="link">See their work<span className="sr-only"> (opens in a new tab)</span></Link></p>
                </div>
                <div aria-hidden className="col-start-2 grid grid-cols-3 gap-1.5 sm:col-start-3">{o.pictures.map((s) => <span key={s} className="relative aspect-square overflow-hidden rounded-picture bg-bed"><Image src={s} alt="" fill sizes="6rem" className="object-cover" /></span>)}</div>
              </div>
            </li>
          );
        })}
      </ul>
      {!all && options.length > shown.length && <button type="button" className="btn-quiet mt-1 text-sm" onClick={() => setAll(true)}>Show {count(options.length - shown.length, "designer")} who mostly do other work</button>}
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Submit busy="Sending" disabled={!picked.length}>{picked.length ? `Send to ${count(picked.length, "designer")}` : "Send"}</Submit>
        <p className="text-sm text-ash">{full ? "That is the most you can ask at a time." : `Pick up to ${room}. Three is usually enough to compare.`}{shown.some((o) => o.student) && " Students are listed first, to help them get their first paid jobs."}{nobody && ` Nobody lists ${nobody.toLowerCase()} yet, so this is everyone.`}</p>
      </div>
      <FormMessage />
    </Form>
  );
}

/** Hiring is the checkout of a design project, so this is where we ask for an email, unless we know it. */
export function HireButton({ code, proposalId, name, price, first, email }: { code: string; proposalId: string; name: string; price: string; first: boolean; email: string | null }) {
  const [asking, setAsking] = useState(false), label = `Hire ${name} for ${price}`, look = first ? "go" : "plain";
  if (!email && !asking) return <button type="button" className={cx("btn w-full", `btn-${look}`)} onClick={() => setAsking(true)}>{label}</button>;
  return (
    <Form action={hire} quiet>
      <input type="hidden" name="code" value={code} /><input type="hidden" name="proposalId" value={proposalId} />
      {!email && <TextField className="mb-4" label="Email" name="email" type="email" autoComplete="email" inputMode="email" autoFocus required hint={`For your receipt, and to tell you when the files are ready. ${name} does not see it.`} />}
      <Submit look={look} className="w-full" busy="Opening payment">{email ? label : `Continue to pay ${price}`}</Submit><FormMessage />
    </Form>
  );
}

/** Approving pays the designer, so it asks which file and says what will happen. */
export function Decide({ orderCode, files, left }: { orderCode: string; files: { id: string; filename: string }[]; left: number }) {
  const [changing, setChanging] = useState(false);
  if (changing) return (
    <Form action={requestChanges} clearWhenDone onDone={() => setChanging(false)} className="max-w-xl">
      <input type="hidden" name="orderCode" value={orderCode} />
      <TextArea label="What needs to change?" name="note" rows={4} maxLength={3000} hint={left > 0 ? `This uses one of your ${count(left, "round")} of changes.` : "You have used the rounds included in the quote. Message your designer to agree on more."} />
      <div className="mt-4 flex flex-wrap items-center gap-5"><Submit look="plain" busy="Sending">Ask for changes</Submit><button type="button" className="btn-quiet" onClick={() => setChanging(false)}>Back</button></div>
    </Form>
  );
  return (
    <div>
      <Form action={approve} quiet className="max-w-xl">
        <input type="hidden" name="orderCode" value={orderCode} />
        {files.length > 1 ? (
          <fieldset className="mb-4"><legend className="mb-2 text-sm font-bold">Which file should be printed?</legend><div className="grid gap-2">{files.map((f, i) => <label key={f.id} className="choice cursor-pointer items-center gap-3 px-4 py-2.5 text-sm"><input type="radio" name="fileId" value={f.id} defaultChecked={i === 0} className="tick" /><span className="break-all">{f.filename}</span></label>)}</div></fieldset>
        ) : <input type="hidden" name="fileId" value={files[0]?.id ?? ""} />}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2"><Submit busy="Approving">Approve this design</Submit><button type="button" className="btn-quiet" onClick={() => setChanging(true)}>Ask for changes</button></div>
        <FormMessage />
      </Form>
      <p className="mt-3 text-sm text-ash">Approving pays your designer and cannot be undone. Next you can have it printed.</p>
    </div>
  );
}

export function PrintProject({ projectId, again }: { projectId: string; again: boolean }) {
  return <Form action={printProject} quiet><input type="hidden" name="projectId" value={projectId} /><Submit look={again ? "plain" : "go"} busy="Getting the price">{again ? "Print another" : "Print this design"}</Submit><FormMessage /></Form>;
}

export function AskSomeoneElse({ code, label = "Ask someone else" }: { code: string; label?: string }) {
  return <Form action={askSomeoneElse} quiet><input type="hidden" name="code" value={code} /><Submit busy="Copying your brief">{label}</Submit><FormMessage /></Form>;
}

export function CloseBrief({ code, told }: { code: string; told: number }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="btn-quiet text-sm" onClick={() => setSure(true)}>I no longer need this</button>;
  return (
    <Form action={closeBrief} quiet className="border-l-[6px] border-ink bg-desk p-4 text-sm">
      <input type="hidden" name="code" value={code} />
      <p>Close this brief?{told > 0 && ` We will tell the ${told === 1 ? "designer" : `${told} designers`} you asked, so they can stop working on a price.`}</p>
      <div className="mt-3 flex flex-wrap gap-3"><Submit look="stop" small busy="Closing">Yes, close it</Submit><button type="button" className="btn btn-sm btn-plain" onClick={() => setSure(false)}>Keep it open</button></div>
      <FormMessage />
    </Form>
  );
}
