import Image from "next/image";
import { cx } from "@/lib/cx";
import { MAP, project } from "@/lib/map";

export type Pin = { id: string; label: string; lat: number; lng: number; near?: boolean };

/** Every suburb in the country as a dot, with makers placed over them at their public, shifted position. */
export function MakerMap({ pins, you, dark, className }: { pins: Pin[]; you?: { lat: number; lng: number; label: string } | null; dark?: boolean; className?: string }) {
  const here = you ? project(you.lat, you.lng) : null;
  return (
    <div className={cx("relative", className)} style={{ aspectRatio: MAP.ratio }} role="img" aria-label={`Map of Australia showing ${pins.length} ${pins.length === 1 ? "maker" : "makers"}`}>
      <Image src="/img/australia.png" alt="" fill unoptimized loading={dark ? "eager" : "lazy"} className={cx("opacity-55", dark && "invert")} />
      {pins.map((p) => {
        const at = project(p.lat, p.lng);
        return at && <span key={p.id} title={p.label} className={cx("absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px]", dark ? "border-ink bg-paper" : "border-paper bg-ink", p.near && "size-6 border-ink bg-go!")} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }} />;
      })}
      {here && <span title={you!.label} className={cx("absolute h-7 w-0.5 -translate-x-1/2 -translate-y-full", dark ? "bg-paper" : "bg-ink")} style={{ left: `${here.x * 100}%`, top: `${here.y * 100}%` }}><i className={cx("absolute -top-1 left-1/2 size-3 -translate-x-1/2 rotate-45", dark ? "bg-paper" : "bg-ink")} /></span>}
    </div>
  );
}
