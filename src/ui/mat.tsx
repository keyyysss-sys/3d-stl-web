import Image from "next/image";
import Link from "@/ui/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { matStyle } from "@/lib/mats";
import tops from "@/lib/tops.json";
import { WidePicture } from "./wide-picture";

/** Centimetres on the mat something is lying on. */
export const cm = (n: number) => `calc(var(--cm) * ${Number(n.toFixed(3))})`;

/** A mat as wide as the window. The words inside keep to the page's width, and its lines hang from their left edge. */
export function MatBand({ mat, className, children, ...rest }: { mat?: string; className?: string; children: ReactNode; "aria-labelledby"?: string; "aria-label"?: string }) {
  return (
    <section {...rest} className="mat-band on-dark" style={mat ? matStyle(mat) : undefined}>
      <div className={cx("wrap", className)}><div aria-hidden className="mat-grid mat-lines" />{children}</div>
    </section>
  );
}

export type Top = keyof typeof tops;
export const topOf = (slug: string) => (slug in tops ? tops[slug as Top] : null);

/**
 * A real part from the library, seen from above and lying on the mat at its true size. Works on any mat, whatever a centimetre
 * is there. The picture is wider than the part because it carries its shadow. It never goes ahead of anything: on a slow phone the words
 * of the page would wait for it.
 */
export function Thing({ slug, name, eager, still, label }: { slug: Top; name: string; /** For the first screen. A width says from which window on, for a part that smaller ones hide. */ eager?: boolean | string; /** A picture only, for a part nobody can open from here. */ still?: boolean; /** More classes for the name beside it. Never `hidden`: without its name the link says nothing to a screen reader. */ label?: string }) {
  const t = tops[slug], mm = (n: number) => cm(n / 10), box = { width: mm(t.wide), height: mm(t.deep) };
  const picture = { src: `/renders/top-${slug}.webp`, alt: "", width: Math.round(t.pictureWide * 5), height: Math.round(t.pictureDeep * 5), sizes: `${Math.round(t.pictureWide * 2.8)}px`, className: "pointer-events-none absolute max-w-none", style: { left: mm(-t.left), top: mm(-t.top), width: mm(t.pictureWide), height: mm(t.pictureDeep) } };
  const inside = (
    <>
      {typeof eager === "string" ? <WidePicture from={eager} {...picture} fetchPriority="auto" /> : <Image {...picture} alt="" loading={eager ? "eager" : "lazy"} />}
      <span className={cx("absolute top-full -left-1 mt-1 bg-mat px-1 font-drawing text-sm leading-tight whitespace-nowrap text-print group-hover:underline", label)}>{name}, {Math.round(t.wide)} mm</span>
    </>
  );
  return still ? <div className="relative" style={box}>{inside}</div> : <Link href={`/designs/${slug}`} className="group relative block" style={box}>{inside}</Link>;
}
