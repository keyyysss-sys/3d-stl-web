import { cx } from "@/lib/cx";

/** A dimension line with stops at each end and its figure in the gap. */
export function Dim({ x1, y1, x2, y2, text, gap = 6 }: { x1: number; y1: number; x2: number; y2: number; text: string; gap?: number }) {
  const up = x1 === x2, mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  return (
    <g>
      {up ? <path d={`M${x1} ${y1}V${my - gap / 2}M${x1} ${my + gap / 2}V${y2}M${x1 - 1.1} ${y1}h2.2M${x1 - 1.1} ${y2}h2.2`} /> : <path d={`M${x1} ${y1}H${mx - gap / 2}M${mx + gap / 2} ${y1}H${x2}M${x1} ${y1 - 1.1}v2.2M${x2} ${y1 - 1.1}v2.2`} />}
      <text x={mx} y={my} dy="0.35em" textAnchor="middle">{text}</text>
    </g>
  );
}

/**
 * The control knob from the design library, drawn from its own geometry: seen from above, and cut through the
 * middle. The figures are the model's real dimensions.
 */
export function KnobDrawing({ className }: { className?: string }) {
  const grip = Array.from({ length: 361 }, (_, i) => {
    const t = (i / 360) * 2 * Math.PI, r = 15.6 + 0.55 * Math.cos(36 * t);
    return `${(r * Math.cos(t)).toFixed(2)} ${(r * Math.sin(t)).toFixed(2)}`;
  }).join("L");
  const half = "M3.08 0H5.6V-5H13.4V0H17.2L18 -.8V-3.2L17.2 -4H16.15V-17.2L14.35 -19H0V-13H3.08Z";
  return (
    <svg viewBox="-33 -30 106 64" className={cx("block w-full", className)} role="img" aria-label="Drawing of a control knob with the three sizes a designer needs: 36 millimetres across, 19 millimetres tall, and a 6 millimetre shaft with a flat side.">
      <defs>
        <pattern id="cut" width="1.5" height="1.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V1.5" stroke="currentColor" strokeWidth=".22" /></pattern>
      </defs>
      <g fill="none" stroke="currentColor" strokeWidth=".42" strokeLinejoin="round" strokeLinecap="round">
        <circle r="18" /><path d={`M${grip}Z`} strokeWidth=".32" /><circle r="13.8" strokeWidth=".2" />
        <path d="M-.95 6V13.7M.95 6V13.7M-.95 6A.95 .95 0 0 1 .95 6" transform="rotate(180)" strokeWidth=".3" />
        <g transform="translate(47 9.5)">
          <path d={half} fill="url(#cut)" /><path d={half} transform="scale(-1 1)" fill="url(#cut)" />
        </g>
        <g strokeWidth=".16" strokeDasharray="3 .9 .6 .9"><path d="M-21 0H21M0 -21V21M47 -13.5V13.5" /></g>
        <g strokeWidth=".2" fontSize="4" className="[&_text]:fill-current [&_text]:stroke-none" fontFamily="var(--font-drawing)">
          <path d="M-18 1.5V28M18 1.5V28M65.2 9.5H71.5M61.6 -9.5H71.5M43.92 10.5V21.5M50.08 10.5V21.5" strokeWidth=".14" />
          <Dim x1={-18} y1={26.5} x2={18} y2={26.5} text="36" gap={8} />
          <Dim x1={70} y1={-9.5} x2={70} y2={9.5} text="19" gap={6} />
          <path d="M39.5 20H43.92M50.08 20H54.5M43.92 18.9v2.2M50.08 18.9v2.2" />
          <text x="47" y="28" textAnchor="middle">6 shaft</text>
        </g>
      </g>
    </svg>
  );
}
