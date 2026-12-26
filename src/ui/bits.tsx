import Link from "next/link";
import type { ReactNode } from "react";
import { money } from "@/lib/format";
import { cx } from "@/lib/cx";

/** Black means it is happening, outlined means somebody is waiting, red means it needs fixing. */
export type Tone = "on" | "wait" | "problem" | "off";
export function Status({ tone = "wait", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-flex min-h-6 items-center rounded-picture px-2 text-xs font-bold leading-none whitespace-nowrap",
      tone === "on" && "bg-ink text-paper", tone === "wait" && "border-[1.5px] border-ink", tone === "problem" && "bg-stop text-paper", tone === "off" && "bg-desk text-ash")}>{children}</span>
  );
}

/** Earned from finished orders only, so most new people have none. We say that instead of showing empty stars. */
export function Rating({ sum, count, className }: { sum: number; count: number; className?: string }) {
  if (!count) return <span className={cx("text-ash", className)}>New, no reviews yet</span>;
  return <span className={cx("figures", className)}><b>{(sum / count).toFixed(1)}</b> out of 5 from {count} {count === 1 ? "review" : "reviews"}</span>;
}

/** Where a student studies, in one line. Only ever shown for a confirmed school address. */
export const Studies = ({ s }: { s: { course: string; school: string } }) => <span className="break-words"><b>Student</b>: {s.course}, {s.school}</span>;

export function DemoTag() {
  return <span title="Made up for trying the site. Not a real person." className="inline-flex min-h-5 items-center rounded-picture border border-ash bg-paper px-1.5 text-xs font-bold leading-none text-ash">Demo</span>;
}

/** An empty list under a heading. The line runs as wide as the tables around it, the words stop where they are easy to read. */
export const Nothing = ({ children }: { children: ReactNode }) => <div className="mt-3 border-t-2 border-ink pt-4"><p className="max-w-prose text-ash">{children}</p></div>;

export function Notice({ tone = "note", title, children, className }: { tone?: "note" | "problem"; title?: string; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === "problem" ? "alert" : undefined} className={cx("border-l-[6px] py-3 pr-4 pl-4", tone === "problem" ? "border-stop bg-stop-pale" : "border-ink bg-desk", className)}>
      {title && <p className="font-bold">{title}</p>}
      {children && <div className={cx("text-sm", title && "mt-1")}>{children}</div>}
    </div>
  );
}

/** What customer and maker told each other when a person priced the part. Both see the same words. */
export function Said({ said, you, className }: { said: { customer: string; maker: string }; you: "customer" | "maker" | "staff"; className?: string }) {
  const by = { customer: you === "customer" ? "You asked for" : you === "maker" ? "They asked for" : "The customer asked for", maker: you === "maker" ? "You said with your price" : "The maker said with the price" };
  return <div className={cx("grid gap-2 text-sm", className)}>{(["customer", "maker"] as const).map((k) => said[k] && <p key={k}><b>{by[k]}:</b> {said[k]}</p>)}</div>;
}

/** Label and value rows, the way a job card lists them. */
export function Specs({ rows, className }: { rows: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cx("text-sm", className)}>
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-6 border-b border-line py-2.5 last:border-0">
          <dt className="max-w-[45%] shrink-0 text-ash">{k}</dt>
          <dd className="figures text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export type PriceLine = { label: string; cents: number; note?: ReactNode; /** What to say when it comes to nothing. Only postage is ever free. */ zero?: string };
/** Price lines that always add up, with the total set apart by a heavy rule. */
export function Docket({ lines, totalCents, totalLabel = "Total", foot }: { lines: PriceLine[]; totalCents: number; totalLabel?: string; foot?: ReactNode }) {
  return (
    <div className="figures">
      {lines.map((l, i) => (
        <div key={i} className="flex items-baseline justify-between gap-6 border-b border-line py-2 leading-snug">
          <div>{l.label}{l.note && <div className="text-xs text-ash">{l.note}</div>}</div>
          <div className="whitespace-nowrap">{l.cents === 0 ? (l.zero ?? "Free") : money(l.cents)}</div>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-6 border-t-2 border-ink pt-3">
        <b>{totalLabel}</b>
        <b className="text-2xl tracking-tight">{money(totalCents)}</b>
      </div>
      {foot && <div className="mt-1 text-right text-xs text-ash">{foot}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="border-y-2 border-ink py-10">
      <h2 className="text-xl">{title}</h2>
      {children && <div className="mt-2 max-w-prose text-ash">{children}</div>}
      {action && <Link href={action.href} className="btn btn-plain mt-6">{action.label}</Link>}
    </div>
  );
}

export function Swatch({ hex, className }: { hex: string; className?: string }) {
  return <span aria-hidden className={cx("inline-block size-5 rounded-full border border-ink/40", className)} style={{ background: hex }} />;
}

/** Moving bars for work that has no honest percentage. */
export function Working({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="grid gap-3">
      <div className="working" />
      <p className="text-sm">{children}</p>
    </div>
  );
}

export function PageHead({ title, children, aside }: { title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pt-10 pb-8 md:pt-14">
      <div className="max-w-3xl">
        <h1 className="text-3xl">{title}</h1>
        {children && <div className="mt-4 max-w-2xl text-lg text-ash">{children}</div>}
      </div>
      {aside}
    </header>
  );
}

/** Paragraphs from plain text. Nothing a person types is ever treated as HTML. */
export function Prose({ text, className }: { text: string; className?: string }) {
  return <div className={cx("prose grid gap-4", className)}>{text.split(/\n{2,}/).filter(Boolean).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}</div>;
}
