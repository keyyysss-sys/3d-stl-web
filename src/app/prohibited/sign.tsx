import { cx } from "@/lib/cx";

/** A prohibition sign for our trade: a printer's nozzle laying down a part, struck out, on a galvanised post. */
export function NoPrinting({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 400" role="img" aria-label="Road sign: no printing" className={cx("block", className)}>
      <rect x="152" y="300" width="16" height="100" fill="#d5d7d9" />
      <circle cx="160" cy="160" r="156" fill="#fff" stroke="#cfd2d5" strokeWidth="2" />
      <g fill="#000">
        <path d="M124 78h72v34h-72zM132 116h56v10h-56zM132 130h56v10h-56zM140 144h40l-13 25h-14z" />
        <path d="M155 172h10v7h-10z" />
        <path d="M112 182h53v9h-53zM112 194h96v9h-96zM112 206h96v9h-96zM112 218h96v9h-96z" />
        <path d="M88 234h144v7H88z" />
      </g>
      <circle cx="160" cy="160" r="134" fill="none" stroke="#bd1a1a" strokeWidth="28" />
      <path d="M65 65 255 255" stroke="#bd1a1a" strokeWidth="28" />
    </svg>
  );
}
