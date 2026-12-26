import Image from "next/image";
import type { ReactNode } from "react";
import tops from "@/lib/tops.json";
import { cm, MatBand } from "./mat";

/** The rim of our planter from above: 119 mm across, 24 flutes. */
export const RIM = `M${Array.from({ length: 144 }, (_, i) => { const a = (i / 144) * 2 * Math.PI, r = 57.6 + 1.9 * Math.cos(24 * a); return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`; }).join("L")}Z`;

/** Where something should lie and does not. */
export function Outline({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={className} style={{ width: cm(11.9) }}>
      <svg viewBox="-60 -60 120 120" aria-hidden className="block w-full overflow-visible"><path d={RIM} fill="none" stroke="rgb(var(--print))" strokeWidth="1.1" strokeDasharray="4 3" strokeLinejoin="round" /></svg>
      {label && <p className="mt-1 -ml-1 w-fit bg-mat px-1 font-drawing text-sm leading-tight text-print">{label}</p>}
    </div>
  );
}

const CRACK = "46% 0, 51% 16%, 44% 30%, 53% 44%, 46% 58%, 54% 71%, 48% 84%, 51% 100%";
/** The same planter after a fall. One picture, cut along one crack, with the halves pushed apart. */
function Broken() {
  const t = tops["fluted-planter"], half = (clip: string, move: string) => (
    <Image src="/renders/top-fluted-planter.webp" alt="" width={Math.round(t.pictureWide * 5)} height={Math.round(t.pictureDeep * 5)} loading="eager" className="absolute max-w-none" style={{ left: cm(-t.left / 10), top: cm(-t.top / 10), width: cm(t.pictureWide / 10), height: cm(t.pictureDeep / 10), clipPath: `polygon(${clip})`, transform: move }} />
  );
  return <div aria-hidden className="relative" style={{ width: cm(t.wide / 10), height: cm(t.deep / 10) }}><span className="absolute top-[84%] left-[50%] h-[24%] w-[34%] rounded-full bg-ink/45 blur-lg" />{half(`0 0, ${CRACK}, 0 100%`, "translate(-3%, 1%) rotate(-5deg)")}{half(`100% 0, ${CRACK}, 100% 100%`, "translate(5%, -1%) rotate(6deg)")}</div>;
}

/** For the pages nobody meant to visit: a mat with a part missing, or one that fell to bits. */
export function EmptyMat({ title, broken, children }: { title: string; broken?: boolean; children: ReactNode }) {
  return (
    <>
      <MatBand className="grid items-center gap-x-[calc(var(--cm)*3)] gap-y-[calc(var(--cm)*2)] pt-[calc(var(--cm)*3.8)] pb-[calc(var(--cm)*3)] sm:grid-cols-[minmax(0,1fr)_auto]">
        <h1 className="max-w-[11ch] text-4xl">{title}</h1>
        <div className="lg:mr-[calc(var(--cm)*4)]">{broken ? <div className="pl-[calc(var(--cm)*0.75)]"><Broken /></div> : <Outline label="Nothing, 0 mm" />}</div>
      </MatBand>
      <div className="wrap py-10 md:py-14">{children}</div>
    </>
  );
}
