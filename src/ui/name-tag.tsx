import Link from "@/ui/link";
import { Fragment, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { hobbiesOf, intoText, joined } from "@/lib/hobbies";
import { matStyle } from "@/lib/mats";
import { DemoTag } from "./bits";

export type Tag = { /** What they do and where, on the coloured band: "Prints in Brunswick". */ does: string; name: string; into: readonly string[]; mat: string; isDemo?: boolean };

/** A name is written as big as fits on one line, down to a size that is still easy to read. Widths are the marker's own, in ems, rounded up. */
const written = (name: string, most: number, least: number) => {
  const wide = [...name].reduce((n, c) => n + (/[MWmw]/.test(c) ? 1 : /[fijlrtI .,'’-]/.test(c) ? 0.42 : 0.7), 0);
  return { fontSize: `clamp(${least}rem, ${(97 / Math.max(wide, 2)).toFixed(1)}cqi, ${most}rem)` };
};

/** The sticker people wear at a club night: what they do, their name in marker, and what to talk to them about. */
export function NameTag({ tag: t, href, as: Name = "p", className, children, big }: { tag: Tag; href?: string; as?: "h1" | "h2" | "h3" | "h4" | "p"; className?: string; children?: ReactNode; big?: boolean }) {
  const into = intoText(t.into);
  return (
    <div className={cx("lying relative flex flex-col rounded-[9px] bg-paper p-1.5 text-ink", href && "group", className)} style={matStyle(t.mat)}>
      <p className={cx("flex items-center rounded-[5px] bg-mat px-2.5 leading-tight font-bold text-paper", big ? "min-h-9 text-base" : "min-h-7 text-sm")}>{t.does}</p>
      <div className={cx("@container px-2.5", big ? "pt-3 pb-3" : "pt-2 pb-1.5")}>
        <Name className="font-marker leading-[1.1] font-bold tracking-normal break-words" style={big ? written(t.name, 3.25, 2) : written(t.name, 2, 1.25)}>
          {href ? <Link href={href} className="after:absolute after:inset-0 group-hover:underline">{t.name}</Link> : t.name}
        </Name>
        {(into || t.isDemo) && <p className={cx("mt-0.5 leading-snug", big ? "text-lg" : "text-sm")}>{into && `Into ${into}`} {t.isDemo && <span className="ml-0.5 inline-block align-[0.08em]"><DemoTag /></span>}</p>}
        {children}
      </div>
    </div>
  );
}

/** A tag nobody has written on yet. */
export function BlankTag({ href, does, children, className }: { href: string; does: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cx("group relative flex flex-col rounded-[9px] border-2 border-dashed border-print p-1 text-paper", className)}>
      <span className="flex min-h-7 items-center rounded-[5px] border-b-2 border-dashed border-print/60 bg-mat px-2.5 text-sm leading-tight font-bold">{does}</span>
      <span className="px-2.5 pt-2 pb-1.5"><span className="block font-marker text-[2rem] leading-[1.05] font-bold">You?</span><span className="mt-1 block text-sm leading-snug group-hover:underline">{children}</span></span>
    </Link>
  );
}

/** A name on a strip of its owner's mat, for lists and tables where a whole tag would not fit. */
export function NameStrip({ name, mat, href, className }: { name: string; mat: string; href?: string; className?: string }) {
  const look = cx("inline-block max-w-full rounded-[5px] bg-mat px-2.5 py-1 font-marker text-[1.375rem] leading-[1.15] font-bold break-words text-paper", className);
  return href ? <Link href={href} className={cx(look, "hover:underline")} style={matStyle(mat)}>{name}</Link> : <span className={look} style={matStyle(mat)}>{name}</span>;
}

/** One line for places without room for a tag. */
export const Into = ({ ids, className }: { ids: readonly string[]; className?: string }) => (intoText(ids) ? <span className={className}>Into {intoText(ids)}</span> : null);

/** The same words, each one opening what there is for that hobby. */
export function IntoLinks({ ids }: { ids: readonly string[] }) {
  return <>{hobbiesOf(ids).map((h, i, all) => <Fragment key={h.id}><Link href={`/into/${h.id}`} className="link">{h.name}</Link>{joined(all, i)}</Fragment>)}</>;
}
