import { cx } from "@/lib/cx";

/** How to photograph a broken part: flat, from straight above, with something of known size beside it. */
export function PhotoDrawing({ className }: { className?: string }) {
  const ticks = Array.from({ length: 101 }, (_, i) => `M${i} 0v${i % 10 === 0 ? 6 : i % 5 === 0 ? 4.4 : 2.8}`).join("");
  return (
    <svg viewBox="-9 -10 126 81" className={cx("block w-full", className)} role="img" aria-label="A photo frame around a snapped bracket and its missing arm, lying flat beside a ruler.">
      <g fill="none" stroke="currentColor" strokeWidth=".55" strokeLinejoin="round" strokeLinecap="round">
        {/* The frame of the photo. */}
        <path d="M-7 4V-8H5M103 -8H115V4M115 57V69H103M5 69H-7V57" strokeWidth="1.5" />
        {/* The bracket, with a hand-traced break. */}
        <path className="fill-paper" d="M6 6H44A5 5 0 0 1 49 11V25.5L46.8 27.6 47.6 30 44.9 31.4 43.4 29.9 41 31.3 39.3 29.5 37 30.9V19A2 2 0 0 0 35 17H6A5.5 5.5 0 0 1 6 6Z" />
        <circle cx="8.5" cy="11.5" r="2.4" /><circle cx="25" cy="11.5" r="2.4" />
        {/* The piece that came off, turned slightly the way it landed. */}
        <g transform="rotate(9 74 24) translate(21 -4)"><path className="fill-paper" d="M37 33.6 39.3 32.3 41 34 43.4 32.6 44.9 34.1 47.6 32.7 46.8 30.3 49 28.2V41A5 5 0 0 1 44 46H40A3 3 0 0 1 37 43Z" /></g>
        <path d="M51.5 25.5C55 24 58 24 60.5 25.5" strokeWidth=".35" strokeDasharray="1.6 1.2" />
        {/* The ruler, true to the same scale as the part. */}
        <g transform="translate(3 50)"><path className="fill-paper" d="M-4 0H105V11H-4Z" /><path d={ticks} strokeWidth=".25" /><g fontSize="3.6" fontFamily="var(--font-drawing)" className="fill-current" stroke="none" textAnchor="middle">{Array.from({ length: 11 }, (_, i) => <text key={i} x={i * 10} y="9.6">{i * 10}</text>)}</g></g>
      </g>
    </svg>
  );
}
