import Link from "next/link";
import { noNul } from "@/lib/typed";

const ELSEWHERE = {
  designs: ["/designs", "look through designs"], upload: ["/upload", "upload a file"], brief: ["/brief", "have it designed"], fix: ["/brief/fix", "have a part remade"], printers: ["/printers", "find a maker"], designers: ["/designers", "find a designer"],
} as const;

/** Shown when the search box chose this page, so a wrong guess costs one press. */
export function Searched({ q, here }: { q: string; here: keyof typeof ELSEWHERE }) {
  const others = (Object.keys(ELSEWHERE) as (keyof typeof ELSEWHERE)[]).filter((k) => k !== here);
  return (
    <p className="border-b border-line bg-desk">
      <span className="wrap block py-3 text-sm">
        You searched for “{q}”. Not what you meant? You can{" "}
        {others.map((k, i) => <span key={k}>{i > 0 && (i === others.length - 1 ? " or " : ", ")}<Link className="link" href={`${ELSEWHERE[k][0]}?${new URLSearchParams({ q, ...(k === "designs" && { words: q }) })}`}>{ELSEWHERE[k][1]}</Link></span>)}.
      </span>
    </p>
  );
}
/** One value from the address bar, trimmed, or nothing. */
export const one = (v: string | string[] | undefined, max = 300) => noNul((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, max) || null;
