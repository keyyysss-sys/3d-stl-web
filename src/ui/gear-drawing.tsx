import { cx } from "@/lib/cx";
import { Dim } from "./drawing";

const at = (r: number, t: number) => `${(r * Math.cos(t)).toFixed(2)} ${(r * Math.sin(t)).toFixed(2)}`;

/** One involute tooth after another: module 2, 24 teeth, 20 degree pressure angle. The same maths makes the printable model. */
const teeth = (() => {
  const n = 24, pitch = 24, base = pitch * Math.cos(Math.PI / 9), tip = 26, root = 21.5;
  const inv = (r: number) => { const a = Math.acos(Math.min(1, base / r)); return Math.tan(a) - a; };
  const half = Math.PI / (2 * n) - 0.12 / (2 * pitch) + inv(pitch), flank = Array.from({ length: 7 }, (_, k) => base + ((tip - base) * k) / 6);
  const points = Array.from({ length: n }, (_, i) => {
    const c = (i / n) * 2 * Math.PI;
    return [at(root, c - half), ...flank.map((r) => at(r, c - half + inv(r))), ...flank.toReversed().map((r) => at(r, c + half - inv(r))), at(root, c + half)].join("L");
  });
  return `M${points.join("L")}Z`;
})();
const holes = Array.from({ length: 6 }, (_, i) => [14.2 * Math.sin((i * Math.PI) / 3), -14.2 * Math.cos((i * Math.PI) / 3)]);

/** The 24-tooth gear from the design library, from the front and cut down the middle. Every figure is the model's own. */
export function GearDrawing({ className }: { className?: string }) {
  return (
    <svg viewBox="-40 -42 128 82" className={cx("block w-full", className)} role="img" aria-label="Drawing of a gear with 24 teeth, 52 millimetres across, 12 millimetres wide with a 20 millimetre hub, and an 8 millimetre bore.">
      <defs><pattern id="gear-cut" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V1.6" stroke="currentColor" strokeWidth=".22" /></pattern></defs>
      <g fill="none" stroke="currentColor" strokeWidth=".45" strokeLinejoin="round" strokeLinecap="round">
        <path d={teeth} transform="rotate(-90)" />
        {holes.map(([x, y]) => <circle key={x + y} cx={x} cy={y} r="4.2" />)}
        <circle r="8.6" /><circle r="7.8" strokeWidth=".2" /><circle r="4.05" />
        <circle r="24" strokeWidth=".16" strokeDasharray="3 .9 .6 .9" />
        <g strokeWidth=".16" strokeDasharray="3 .9 .6 .9"><path d="M-29.5 0H29.5M0 -29.5V29.5M49 0H75" /></g>
        <g transform="translate(52 0)" fill="url(#gear-cut)">
          <path d="M0 -26H12V-18.4H0ZM0 -10H12V-8.6H14.65V-4.05H0ZM17.35 -8.6H19.2L20 -7.8V-4.05H17.35ZM0 26H12V18.4H0ZM0 10H12V8.6H19.2L20 7.8V4.05H0Z" />
          <path fill="none" d="M0 -18.4V-10M12 -18.4V-10M0 18.4V10M12 18.4V10M0 -4.05V4.05M20 -4.05V4.05M14.65 -8.6H17.35" />
        </g>
        <g strokeWidth=".2" fontSize="4" className="[&_text]:fill-current [&_text]:stroke-none" fontFamily="var(--font-drawing)">
          <path d="M-26 1.5V35M26 1.5V35M52 27.5V35M72 9V35M52 -27.5V-33.5M64 -27.5V-33.5M73.5 -4.05H81M73.5 4.05H81M-17.2 -16.7L-23.6 -29.6H-38" strokeWidth=".14" />
          <Dim x1={-26} y1={33.5} x2={26} y2={33.5} text="52" gap={8} />
          <Dim x1={52} y1={33.5} x2={72} y2={33.5} text="20" gap={7} />
          <Dim x1={52} y1={-32} x2={64} y2={-32} text="12" gap={6.5} />
          <path d="M79.5 -10V-4.05M79.5 4.05V10M78.4 -4.05h2.2M78.4 4.05h2.2" /><text x="79.5" y="0" dy=".35em" textAnchor="middle">8</text>
          <text x="-38" y="-36.2">24 teeth</text><text x="-38" y="-31.2">module 2</text>
        </g>
      </g>
    </svg>
  );
}
