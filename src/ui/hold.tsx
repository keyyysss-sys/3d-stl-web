import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { MatBand } from "./mat";
import { PEOPLE } from "./people";

/**
 * What stands on a page while its data is on the way: grey blocks in the shape of what is coming, so nothing jumps when it does.
 * They are for the eye only. A screen reader hears "Loading", once, and any words that are already real.
 * The class `hold` also keeps the footer away until the page is whole (globals.css).
 */
export const Holding = ({ children }: { children: ReactNode }) => <><p role="status" className="sr-only">Loading</p>{children}</>;

export const Block = ({ className }: { className?: string }) => <div aria-hidden className={cx("hold", className)} />;
/** Exactly as tall as `n` lines of the text it stands for. `className` says how big that text is and how far it runs. */
export const Line = ({ n = 1, className }: { n?: number; className?: string }) => <div aria-hidden className={className}>{times(n, (i) => <div key={i} className={cx("flex h-[1lh] items-center", i > 0 && i === n - 1 && "w-2/3")}><div className="hold h-[0.72em] w-full" /></div>)}</div>;
const times = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));

/** The top of a page: its name, if that is always the same, a line about it, and what stands beside them. */
export function HeadHold({ title, wide = "w-72", say = true, aside }: { title?: string; /** How far the name runs, when it is not known yet. */ wide?: string; say?: boolean; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pt-10 pb-8 md:pt-14">
      <div className="w-full max-w-3xl sm:w-auto">{title ? <h1 className="text-3xl">{title}</h1> : <Line className={cx("max-w-full text-3xl", wide)} />}{say && <Line className="mt-4 w-[34rem] max-w-full text-lg" />}</div>
      {aside}
    </div>
  );
}

/** Design cards: the picture, the name, the price and the button. */
export const CardsHold = ({ n, className }: { n: number; className: string }) => (
  <div className={className}>{times(n, (i) => (
    <div key={i}>
      <Block className="aspect-square" />
      <Line className="mt-3 w-4/5 text-base leading-snug" />
      <div className="flex flex-col items-start gap-x-3 gap-y-2 pt-2 sm:flex-row sm:items-center sm:justify-between"><Line className="w-20 text-sm" /><Block className="h-11 w-24" /></div>
    </div>
  ))}</div>
);

/** A sheet of paper lying on a mat, or a name tag. */
export const Paper = ({ className, children }: { className?: string; children?: ReactNode }) => <div className={cx("lying rounded-picture bg-paper text-ink", className)}>{children}</div>;
export const TagHold = ({ big, className }: { big?: boolean; className?: string }) => <Paper className={cx("rounded-[9px]! p-1.5", className)}><Block className={big ? "h-9" : "h-7"} /><Line className={cx("mx-2.5 w-1/2", big ? "mt-3 text-[3.25rem] leading-[1.1]" : "mt-2 text-[2rem] leading-[1.1]")} /><Line className={cx("mx-2.5 w-3/4", big ? "mb-3 text-lg leading-snug" : "mb-1.5 text-sm leading-snug")} /></Paper>;

/** People, each at their own mat. */
export const PeopleHold = ({ n, className }: { n: number; className?: string }) => (
  <ul aria-hidden className={cx(PEOPLE, className)}>{times(n, (i) => <li key={i}><div className="mat p-4 pt-7 pb-16 pl-7"><TagHold className="max-w-72" /></div><div><Line className="w-3/4 text-lg leading-snug" /><Line n={2} className="mt-0.5 text-sm" /></div></li>)}</ul>
);

/** Rows of a list, with a small picture at the front if they have one, and a heading above if its words are not known yet. */
export function RowsHold({ n = 4, title, picture, className }: { n?: number; title?: string; picture?: string; className?: string }) {
  return (
    <div aria-hidden className={className}>
      {title && <Line className={cx("mb-4 max-w-full", title)} />}
      <div className="border-t-2 border-ink">{times(n, (i) => <div key={i} className="flex items-center gap-x-5 border-b border-line py-4">{picture && <Block className={cx("aspect-square shrink-0", picture)} />}<div className="min-w-0 flex-1"><Line className="w-1/2 text-lg" /><Line className="w-3/4 text-sm" /></div><Line className="w-20 text-lg" /></div>)}</div>
    </div>
  );
}
/** Label and value, line by line. */
export const LinesHold = ({ n, className }: { n: number; className?: string }) => <div aria-hidden className={className}>{times(n, (i) => <div key={i} className="flex justify-between gap-6 border-b border-line py-2.5 text-sm"><Line className="w-24" /><Line className="w-16" /></div>)}</div>;

/** The sheet with the next step on it. */
export const SheetHold = ({ className, children }: { className?: string; children: ReactNode }) => <div aria-hidden className={cx("sheet sheet-flush", className)}>{children}</div>;

/** The top of the pages people work from: whose it is, and the tabs. */
export const BarHold = ({ mat, tabs = 4 }: { mat?: string; tabs?: number }) => (
  <MatBand mat={mat} className="pt-[calc(var(--cm)*0.8)]">
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 pt-6 pb-5"><Line className="w-48 text-[2.125rem] leading-none" /><Block className="h-11 w-36" /></div>
    <div className="flex h-12 items-center gap-8 overflow-hidden px-4">{times(tabs, (i) => <Line key={i} className="w-20 shrink-0 text-sm" />)}</div>
  </MatBand>
);
