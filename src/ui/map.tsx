import Image from "next/image";
import { cx } from "@/lib/cx";
import { MAP, project } from "@/lib/map";
import { matStyle } from "@/lib/mats";

export type Pin = { id: string; name: string; suburb: string; mat: string; lat: number; lng: number; near?: boolean };
export const pinsOf = (list: { id: string; displayName: string; suburb: string; mat: string; publicLat: number | null; publicLng: number | null }[], place: unknown): Pin[] =>
  list.filter((m) => m.publicLat !== null).map((m, i) => ({ id: m.id, name: m.displayName, suburb: m.suburb, mat: m.mat, lat: m.publicLat!, lng: m.publicLng!, near: !!place && i === 0 }));

/** Every suburb in the country as a dot, with makers placed over them at their public, shifted position, each in the colour of their mat. Without `pins` nobody knows yet, and it is only a picture. */
export function MakerMap({ pins, you, dark, className }: { pins?: Pin[]; you?: { lat: number; lng: number; label: string } | null; dark?: boolean; className?: string }) {
  const here = you ? project(you.lat, you.lng) : null;
  return (
    <div className={cx("relative", className)} style={{ aspectRatio: MAP.ratio }} {...(pins ? { role: "img", "aria-label": `Map of Australia showing ${pins.length} ${pins.length === 1 ? "maker" : "makers"}` } : { "aria-hidden": true })}>
      <Image src="/img/australia.png" alt="" fill unoptimized loading={dark ? "eager" : "lazy"} className={cx("opacity-55", dark && "invert")} />
      {/* The nearest one is drawn last, so nobody covers it. */}
      {pins?.toSorted((a, b) => Number(!!a.near) - Number(!!b.near)).map((p) => {
        const at = project(p.lat, p.lng);
        return at && (
          <span key={p.id} title={`${p.name}, ${p.suburb}`} className={cx("absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-paper bg-mat shadow-[0_1px_3px_rgb(0_0_0/0.5)]", p.near ? "size-7 border-4" : "size-[1.125rem] border-[3px]")} style={{ ...matStyle(p.mat), left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
            {p.near && <b className={cx("absolute top-1/2 -translate-y-1/2 rounded-[5px] bg-paper px-2 py-0.5 font-marker text-lg leading-tight whitespace-nowrap text-ink", at.x > 0.5 ? "right-full mr-1.5" : "left-full ml-1.5")}>{p.name}</b>}
          </span>
        );
      })}
      {here && <span title={you!.label} className={cx("absolute h-7 w-0.5 -translate-x-1/2 -translate-y-full", dark ? "bg-paper" : "bg-ink")} style={{ left: `${here.x * 100}%`, top: `${here.y * 100}%` }}><i className={cx("absolute -top-1 left-1/2 size-3 -translate-x-1/2 rotate-45", dark ? "bg-paper" : "bg-ink")} /></span>}
    </div>
  );
}
