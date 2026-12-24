import type { ReactNode } from "react";
import { LEGAL } from "@/config";
import { date } from "@/lib/format";
import { env } from "@/server/env";
import { Notice } from "./bits";

export type Clause = { id: string; title: string; body: ReactNode };

/** Says so on the page while nobody qualified has read it. Shown on every page that makes a legal promise. `who` also lists the business details still missing. */
export function DraftNotice({ who = true, className }: { who?: boolean; className?: string }) {
  if (LEGAL.reviewed) return null;
  const missing = !who ? [] : [!LEGAL.name && "the business name", !LEGAL.abn && "its ABN", !LEGAL.address && "a postal address", !env().SUPPORT_EMAIL && "a contact email"].filter(Boolean);
  return (
    <Notice title="This is a draft" className={className}>
      It describes how the site works today. A lawyer has not checked it{missing.length > 0 && <>, and it still needs {missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}` : missing[0]}</>}. It must not go live like this.
    </Notice>
  );
}

/** The mailbox a person reads, or an honest gap where it belongs. */
export function Contact() {
  const to = env().SUPPORT_EMAIL;
  return to ? <a href={`mailto:${to}`} className="link">{to}</a> : <span className="bg-road px-1">[contact email to be added]</span>;
}
export const Blank = ({ value, what }: { value: string; what: string }) => (value ? <>{value}</> : <span className="bg-road px-1">[{what} to be added]</span>);

/** Numbered, because people need to be able to say "clause 6". The list on the left stays put while you read. */
export function Clauses({ items }: { items: Clause[] }) {
  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label="On this page" className="self-start lg:sticky lg:top-6">
        <ol className="border-t-2 border-ink text-sm">{items.map((c, i) => <li key={c.id} className="border-b border-line"><a href={`#${c.id}`} className="flex gap-3 py-2 hover:underline"><span className="figures w-5 text-right text-ash">{i + 1}</span>{c.title}</a></li>)}</ol>
      </nav>
      <ol className="grid gap-12">
        {items.map((c, i) => (
          <li key={c.id} id={c.id} className="scroll-mt-6 border-t-2 border-ink pt-5">
            <h2 className="text-xl"><span className="figures mr-3">{i + 1}</span>{c.title}</h2>
            <div className="prose mt-3 grid gap-4 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-2 [&_ul]:pl-5">{c.body}</div>
          </li>
        ))}
        <li className="text-sm text-ash">Last changed {date(`${LEGAL.updated}T00:00:00Z`)}.</li>
      </ol>
    </div>
  );
}
