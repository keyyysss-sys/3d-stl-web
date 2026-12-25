import Image from "next/image";
import type { Look } from "@/server/look";
import { cx } from "@/lib/cx";

const C = Math.cos(Math.PI / 6);

/** A block with the part's real proportions, for files that came without a picture. */
export function PartBox({ size: [x, y, z], className }: { size: [number, number, number]; className?: string }) {
  const s = 66 / Math.max((x + y) * C, (x + y) / 2 + z);
  const p = (a: number, b: number, c: number) => `${(50 + ((a - b) * C - ((x - y) * C) / 2) * s).toFixed(1)} ${(50 + ((a + b) / 2 - c - (x + y) / 4 + z / 2) * s).toFixed(1)}`;
  const face = (...pts: [number, number, number][]) => `M${pts.map((q) => p(...q)).join("L")}Z`;
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={cx("size-full", className)} stroke="#000" strokeWidth="1.5" strokeLinejoin="round">
      <path d={face([0, 0, z], [x, 0, z], [x, y, z], [0, y, z])} fill="#fff" />
      <path d={face([0, y, 0], [x, y, 0], [x, y, z], [0, y, z])} fill="#000" />
      <path d={face([x, y, 0], [x, 0, 0], [x, 0, z], [x, y, z])} fill="#4b4f53" />
    </svg>
  );
}

/**
 * The small square that stands for a thing in a list. Decorative: the name is always next to it. Pictures only one person may
 * open skip Next's image resizer, which fetches without saying who is asking and would get nothing.
 */
export function Tile({ look, className }: { look: Look; className?: string }) {
  return (
    <span aria-hidden className={cx("relative block aspect-square shrink-0 overflow-hidden rounded-picture bg-bed", className)} style={look.src && look.tint ? { background: look.tint } : undefined}>
      {look.src ? <Image src={look.src} alt="" fill sizes="8rem" unoptimized={look.own} className="object-cover" /> : look.size && <PartBox size={look.size} />}
    </span>
  );
}
