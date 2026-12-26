import { cx } from "@/lib/cx";

const C = Math.cos(Math.PI / 6);
/** Isometric, with the corner nearest the viewer at the origin so every printer stands on the same line. */
const at = (x: number, y: number, z: number, bx: number, by: number) => [(x - y) * C - (bx - by) * C, (x + y) / 2 - (bx + by) / 2 - z] as const;
const path = (pts: (readonly [number, number])[], close = true) => `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${close ? "Z" : ""}`;

/**
 * The space a printer can fill, drawn to scale from the maker's own figures, with a 10 cm cube inside so the
 * size means something. Without `fit`, every drawing uses the same scale and they can be compared by eye.
 */
export function BuildSpace({ size: [bx, by, bz], dims, fit, className }: { size: [number, number, number]; dims?: boolean; fit?: boolean; className?: string }) {
  const p = (x: number, y: number, z: number) => at(x, y, z, bx, by);
  const lines: string[] = [];
  for (let x = 50; x < bx; x += 50) lines.push(path([p(x, 0, 0), p(x, by, 0)], false));
  for (let y = 50; y < by; y += 50) lines.push(path([p(0, y, 0), p(bx, y, 0)], false));
  const cx0 = bx / 2 - 50, cy0 = by / 2 - 50, cube = (x: number, y: number, z: number) => p(cx0 + x * 100, cy0 + y * 100, z * 100);
  const pad = dims ? 46 : 3;
  const [l] = p(0, by, 0), [r] = p(bx, 0, 0), top = p(0, 0, bz)[1];
  const box = fit ? [l - pad, top - pad / 3, r - l + pad * 2, -top + pad + pad / 3] : [-226, -520, 452, 526];
  const mid = (a: readonly [number, number], b: readonly [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  const off = 17;
  const d1 = [p(0, by + off, 0), p(bx, by + off, 0)] as const, d2 = [p(bx + off, by, 0), p(bx + off, 0, 0)] as const, d3 = [p(bx + off, -off, 0), p(bx + off, -off, bz)] as const;
  return (
    <svg viewBox={box.map((n) => n.toFixed(1)).join(" ")} className={cx("block w-full", className)} role="img" aria-label={`Prints up to ${bx} by ${by} by ${bz} millimetres. A 10 centimetre cube is drawn inside for scale.`}>
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path d={path([p(0, 0, 0), p(bx, 0, 0), p(bx, by, 0), p(0, by, 0)])} className="fill-road" />
        <path d={lines.join("")} strokeWidth=".7" opacity=".45" />
        <path d={path([p(0, 0, 0), p(0, 0, bz)], false)} strokeWidth="1" />
        <path d={path([cube(0, 1, 0), cube(1, 1, 0), cube(1, 1, 1), cube(0, 1, 1)])} fill="currentColor" />
        <path d={path([cube(1, 1, 0), cube(1, 0, 0), cube(1, 0, 1), cube(1, 1, 1)])} fill="#4b4f53" />
        <path d={path([cube(0, 1, 1), cube(1, 1, 1), cube(1, 0, 1), cube(0, 0, 1)])} className="fill-paper" />
        <path d={path([p(0, 0, bz), p(bx, 0, bz), p(bx, by, bz), p(0, by, bz)])} />
        <path d={[path([p(bx, 0, 0), p(bx, 0, bz)], false), path([p(0, by, 0), p(0, by, bz)], false)].join("")} />
        <path d={path([p(bx, by, 0), p(bx, by, bz)], false)} strokeWidth="1" strokeDasharray="7 6" />
        {dims && (
          <>
            <path d={[path(d1 as never, false), path(d2 as never, false), path(d3 as never, false), ...[[p(0, by + 4, 0), p(0, by + off + 7, 0)], [p(bx, by + 4, 0), p(bx, by + off + 7, 0)], [p(bx + 4, by, 0), p(bx + off + 7, by, 0)], [p(bx + 4, 0, 0), p(bx + off + 7, 0, 0)], [p(bx + 3, -3, bz), p(bx + off + 5, -off - 5, bz)], [p(bx + off - 6, -off + 6, 0), p(bx + off + 5, -off - 5, 0)]].map((s) => path(s as never, false))].join("")} strokeWidth="1" />
            <Label on={mid(...d1)} text={String(bx)} /><Label on={mid(...d2)} text={String(by)} /><Label on={mid(...d3)} text={String(bz)} />
          </>
        )}
      </g>
    </svg>
  );
}

function Label({ on, text }: { on: readonly [number, number]; text: string }) {
  return <text x={on[0]} y={on[1]} dy=".35em" textAnchor="middle" className="fill-ink stroke-paper" strokeWidth="9" paintOrder="stroke" fontSize="17" fontFamily="var(--font-drawing)">{text}</text>;
}
