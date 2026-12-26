import Image from "next/image";
import Link from "next/link";
import { cx } from "@/lib/cx";
import { money, moneyShort } from "@/lib/format";
import { PrintButton } from "./print-button";

type From = { cents: number; postCents: number | null; collect: boolean };
export type CardDesign = { id: string; slug: string; title: string; summary: string; creatorName: string; imagePath: string | null; imageFileId: string | null; tint: string | null; allowsPaidPrinting: boolean; modelFileId: string | null; sourceId: string; from: From | null };
export const pictureOf = (d: Pick<CardDesign, "imagePath" | "imageFileId">) => d.imagePath ?? (d.imageFileId ? `/api/files/${d.imageFileId}` : null);

/** NASA's own pictures are plain renders on white. Dropping the white out lets them sit on our background without cropping the model. */
export const fitOf = (d: Pick<CardDesign, "sourceId">) => (d.sourceId === "nasa" ? "object-contain mix-blend-multiply" : "object-cover");

/** What a "from" price leaves out. The smallest delivery charge has to stand beside the price, not turn up at the end. */
export function deliveryNote(from: Omit<From, "cents">[]): string {
  const post = from.flatMap((f) => f.postCents ?? []), free = from.some((f) => f.collect);
  if (!post.length) return free ? "Collecting is free, and postage is added on the next page." : "Delivery is added on the next page.";
  return `Delivery starts at ${money(Math.min(...post))}${free ? ", or collect it for free" : ""}.`;
}

/** Goes once above every list of cards. */
export function PricesNote({ items, className }: { items: Pick<CardDesign, "from">[]; className?: string }) {
  const from = items.flatMap((d) => d.from ?? []);
  return from.length ? <p className={cx("figures text-sm text-ash", className)}>Prices are for one, from the cheapest maker taking orders. {deliveryNote(from)}</p> : null;
}

/** Picture first, then the name, what it costs and one way to buy it. */
export function DesignCard({ d, big, priority, sizes, className }: { d: CardDesign; big?: boolean; priority?: boolean; sizes?: string; className?: string }) {
  const src = pictureOf(d), printable = d.allowsPaidPrinting && !!d.modelFileId;
  return (
    <article className={cx("group flex flex-col", className)}>
      <Link href={`/designs/${d.slug}`} tabIndex={-1} aria-hidden className={cx("relative block overflow-hidden rounded-picture", big ? "aspect-square lg:aspect-auto lg:flex-1" : "aspect-square")} style={{ background: d.tint ?? "#d5d7d9" }}>
        {src && <Image src={src} alt="" fill sizes={sizes ?? "(min-width: 66rem) 25vw, 50vw"} priority={priority} quality={85} className={cx(fitOf(d), "transition-transform duration-500 ease-out group-hover:scale-[1.03]")} />}
      </Link>
      <div className={cx("flex flex-col pt-3", !big && "flex-1")}>
        <h3 className={cx("tracking-tight", big ? "text-xl" : "text-base leading-snug")}><Link href={`/designs/${d.slug}`} className="hover:underline">{d.title}</Link></h3>
        {big && <p className="mt-1 max-w-md text-ash">{d.summary}</p>}
        <div className={cx("mt-auto flex gap-x-3 gap-y-2 pt-2 sm:flex-row sm:items-center sm:justify-between", big ? "items-center justify-between" : "flex-col items-start")}>
          <p className="figures text-sm">{!printable ? <span className="text-ash">{d.allowsPaidPrinting ? "See the original" : "Not for sale"}</span> : d.from ? <>from <b className="text-base">{moneyShort(d.from.cents)}</b></> : <span className="text-ash">Price on next page</span>}</p>
          {printable && <PrintButton designId={d.id} look="plain" small>Print this</PrintButton>}
        </div>
      </div>
    </article>
  );
}
