"use client";

import Image from "next/image";
import Link from "next/link";
import { printDesign } from "@/app/actions/shop";
import { cx } from "@/lib/cx";
import { moneyShort } from "@/lib/format";
import { Form, FormMessage, Submit } from "./form";

export type CardDesign = { id: string; slug: string; title: string; summary: string; creatorName: string; imagePath: string | null; imageFileId: string | null; tint: string | null; allowsPaidPrinting: boolean; modelFileId: string | null; from: { cents: number } | null };
export const pictureOf = (d: Pick<CardDesign, "imagePath" | "imageFileId">) => d.imagePath ?? (d.imageFileId ? `/api/files/${d.imageFileId}` : null);

export function PrintButton({ designId, children = "Print this design", look = "go", small, className }: { designId: string; children?: string; look?: "go" | "plain"; small?: boolean; className?: string }) {
  return (
    <Form action={printDesign} quiet className={className}>
      <input type="hidden" name="designId" value={designId} />
      <Submit look={look} small={small} busy="Pricing" className={small ? undefined : "w-full"}>{children}</Submit>
      <FormMessage />
    </Form>
  );
}

/** Picture first, then the name, what it costs and one way to buy it. */
export function DesignCard({ d, big, priority, sizes, className }: { d: CardDesign; big?: boolean; priority?: boolean; sizes?: string; className?: string }) {
  const src = pictureOf(d), printable = d.allowsPaidPrinting && !!d.modelFileId;
  return (
    <article className={cx("group flex flex-col", className)}>
      <Link href={`/designs/${d.slug}`} tabIndex={-1} aria-hidden className={cx("relative block overflow-hidden rounded-picture", big ? "aspect-square lg:aspect-auto lg:flex-1" : "aspect-square")} style={{ background: d.tint ?? "#d5d7d9" }}>
        {src && <Image src={src} alt="" fill sizes={sizes ?? "(min-width: 66rem) 25vw, 50vw"} priority={priority} quality={85} className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />}
      </Link>
      <div className={cx("flex flex-col pt-3", !big && "flex-1")}>
        <h3 className={cx("tracking-tight", big ? "text-xl" : "text-base leading-snug")}><Link href={`/designs/${d.slug}`} className="hover:underline">{d.title}</Link></h3>
        {big && <p className="mt-1 max-w-md text-ash">{d.summary}</p>}
        <div className={cx("mt-auto flex gap-x-3 gap-y-2 pt-2 sm:flex-row sm:items-center sm:justify-between", big ? "items-center justify-between" : "flex-col items-start")}>
          <p className="figures text-sm">{!printable ? <span className="text-ash">{d.allowsPaidPrinting ? "See the original" : "Not for sale"}</span> : d.from ? <>from <b className="text-base">{moneyShort(d.from.cents)}</b></> : <span className="text-ash">Price on request</span>}</p>
          {printable && <PrintButton designId={d.id} look="plain" small>Print this</PrintButton>}
        </div>
      </div>
    </article>
  );
}
