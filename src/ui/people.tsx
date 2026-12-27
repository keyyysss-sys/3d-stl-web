import Image from "next/image";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { km, moneyShort } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import type { designers, makers } from "@/server/public";
import { Rating, Studies } from "./bits";
import { NameTag, type Tag } from "./name-tag";
import { AVAILABLE, plain } from "./words";

type Maker = Awaited<ReturnType<typeof makers>>[number];
type Designer = Awaited<ReturnType<typeof designers>>[number];

export const makerTag = (m: Pick<Maker, "suburb" | "displayName" | "into" | "mat" | "isDemo">): Tag => ({ does: `Prints in ${m.suburb}`, name: m.displayName, into: m.into, mat: m.mat, isDemo: m.isDemo });
export const designerTag = (d: Pick<Designer, "suburb" | "displayName" | "into" | "mat" | "isDemo">): Tag => ({ does: `Designs in ${d.suburb}`, name: d.displayName, into: d.into, mat: d.mat, isDemo: d.isDemo });

/** A list of cards for people. Each card fills two rows of it: the mat, and what is said under it. */
export const PEOPLE = "grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3 [&>li]:row-span-2 [&>li]:mb-10 [&>li]:grid [&>li]:grid-rows-subgrid [&>li]:gap-y-3";

/** Colours somebody has on the shelf, once each, whatever they are made of. */
export const coloursOf = (printers: { materials: { inStock: boolean; colours: { name: string; hex: string }[] }[] }[]) =>
  [...new Map(printers.flatMap((p) => p.materials).filter((m) => m.inStock).flatMap((m) => m.colours).map((c) => [c.hex.toLowerCase(), c])).values()];
/** What they print with, each only once: "PLA, PETG, TPU". */
export const stockOf = (printers: { materials: { inStock: boolean; name: string }[] }[]) => [...new Set(printers.flatMap((p) => p.materials).filter((m) => m.inStock).map((m) => plain(m.name)))];
const list = (x: string[]) => new Intl.ListFormat("en-AU").format(x);

/** Sample chips of the plastic they have, laid out on their mat the way people keep them: small tiles with a hole to hang them by. */
export function Chips({ colours, className }: { colours: { name: string; hex: string }[]; className?: string }) {
  if (!colours.length) return null;
  return (
    <ul aria-label="Colours on the shelf" className={cx("flex flex-wrap gap-2", className)}>
      {colours.map((c) => (
        <li key={c.hex} title={c.name} className="[filter:drop-shadow(1px_2px_1.5px_rgb(0_0_0/0.35))]">
          <span className="block h-[calc(var(--cm)*2.1)] w-[calc(var(--cm)*1.4)] rounded-[3px] [mask:radial-gradient(circle_at_50%_18%,transparent_0_2.5px,#000_3px)]" style={{ background: c.hex }} />
          <span className="sr-only">{c.name}</span>
        </li>
      ))}
    </ul>
  );
}

/** Somebody who prints, at their own mat: who they are first, then the machines. Goes in a `PEOPLE` grid, which keeps the mats in a row equally tall. */
export function MakerCard({ m, as = "h3", className }: { m: Maker; as?: "h2" | "h3" | "h4"; className?: string }) {
  const chips = coloursOf(m.printers), stock = stockOf(m.printers), get = [m.offersShipping && "Posts anywhere", m.offersCollection && "you can collect"].filter((x) => x !== false);
  return (
    <article className={cx("relative row-span-2 grid grid-rows-subgrid gap-y-3", className)}>
      <div className="mat flex flex-col justify-between gap-5 p-4 pt-7 pl-7" style={matStyle(m.mat)}>
        <NameTag tag={makerTag(m)} as={as} href={`/printers/${m.slug}`} className="w-full max-w-72" />
        <Chips colours={chips.slice(0, 7)} />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-x-5 content-start gap-y-0.5">
        <p className="text-lg leading-snug font-bold">{list(m.printers.map((p) => `${p.model.manufacturer} ${p.model.model}`).filter((x, i, all) => all.indexOf(x) === i))}</p>
        <p className="figures text-lg leading-snug font-bold whitespace-nowrap">{m.distanceKm === null ? m.state : km(m.distanceKm).replace("About ", "")}</p>
        <p className="col-span-2 text-sm text-ash">{stock.join(", ")}. {get.length > 0 && `${get.join(", or ").replace(/^you/, "You")}. `}<Rating sum={m.ratingSum} count={m.ratingCount} /></p>
      </div>
    </article>
  );
}

/** Somebody who draws things, with their work lying on their mat. */
export function DesignerCard({ d, as = "h3", className, children }: { d: Designer; as?: "h2" | "h3" | "h4"; className?: string; children?: ReactNode }) {
  const work = d.portfolio.filter((p) => p.imagePath || p.imageFileId).slice(0, 2), first = d.services[0];
  return (
    <article className={cx("relative row-span-2 grid grid-rows-subgrid gap-y-3", className)}>
      <div className="mat aspect-[5/4]" style={matStyle(d.mat)}>
        {work.map((p, i) => (
          <span key={p.id} aria-hidden className={cx("lying absolute block aspect-square overflow-hidden rounded-[3px] border-[6px] border-paper bg-bed", i ? "top-[11%] right-[4%] w-[38%]" : "top-[11%] left-[8%] w-[50%]")}>
            <Image src={p.imagePath ?? `/api/files/${p.imageFileId}`} alt="" fill sizes="(min-width: 66rem) 16vw, 45vw" className="object-cover" />
          </span>
        ))}
        <NameTag tag={designerTag(d)} as={as} href={`/designers/${d.slug}`} className="absolute! bottom-4 left-7 w-[min(18rem,calc(100%-2.75rem))]" />
      </div>
      <div>
        <p className="font-text text-lg leading-snug">{d.headline}</p>
        {d.student && <p className="mt-2 text-sm"><Studies s={d.student} /></p>}
        <p className={cx("text-sm text-ash", d.student ? "mt-0.5" : "mt-2")}>{AVAILABLE[d.availability]}. <Rating sum={d.ratingSum} count={d.ratingCount} /></p>
        <p className="mt-2 text-sm">{first ? <>{first.title}, <b className="figures">{moneyShort(first.priceCents)}{first.pricing === "hourly" ? " an hour" : ""}</b></> : <>Projects from <b className="figures">{moneyShort(d.minimumProjectCents)}</b></>}</p>
        {children}
      </div>
    </article>
  );
}
