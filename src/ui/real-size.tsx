import { matStyle } from "@/lib/mats";
import { cm, Thing, topOf, type Top } from "./mat";

/** Bank cards are the same size everywhere (ISO/IEC 7810 ID-1), and nearly everyone has one to hold up to the screen. */
const CARD = { wide: 85.6, deep: 53.98 };
const WIDEST = 17;

/**
 * How big a part really is: from above, on a mat with one square to the centimetre, beside a bank card. Our own designs lie there as
 * themselves. For anything else we only know the measurements, so it is an outline.
 */
export function RealSize({ slug, title, size: [x, y] }: { slug: string; title: string; size: [number, number, number] }) {
  const top = topOf(slug), wide = Math.max(top?.wide ?? x, CARD.wide) / 10, shrink = Math.min(1, WIDEST / wide);
  return (
    <figure className="@container">
      <div className="mat overflow-clip p-[calc(var(--cm)*1.25)] pt-[calc(var(--cm)*1.75)] pl-[calc(var(--cm)*1.75)]" style={{ ...matStyle("green"), /* Three more are the edges. */ ["--cm" as string]: `min(${(1.25 * shrink).toFixed(3)}rem, ${(100 / (wide + 3)).toFixed(3)}cqi)` }}>
        <div className="flex flex-wrap items-start gap-x-[calc(var(--cm)*2)] gap-y-[calc(var(--cm)*2.5)] pb-[calc(var(--cm)*1.6)]">
          {top ? <Thing slug={slug as Top} name={title} still label="sr-only" /> : <div aria-hidden className="border-2 border-dashed border-print" style={{ width: cm(x / 10), height: cm(y / 10) }} />}
          <div className="relative rounded-[calc(var(--cm)*0.32)] border-2 border-dashed border-print" style={{ width: cm(CARD.wide / 10), height: cm(CARD.deep / 10) }}><span className="absolute top-full left-0 mt-1 bg-mat pr-1 font-drawing text-sm leading-tight text-print">A bank card</span></div>
        </div>
      </div>
      <figcaption className="mt-2 text-sm text-ash">{top ? "Seen from above" : "The space it takes up, seen from above"}, beside a bank card. One square is a centimetre.</figcaption>
    </figure>
  );
}
