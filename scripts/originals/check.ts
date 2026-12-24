/** Builds every original and reports anything a printer would choke on. Run with `npm run originals:check`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyseMesh, describeIssues } from "../../src/server/mesh/analyse";
import { readMesh } from "../../src/server/mesh/read";
import { ORIGINALS } from "./models";
import { toStl } from "./shapes";

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
let bad = 0;
for (const o of ORIGINALS) {
  const m = o.build(), stl = toStl(m, o.slug), a = analyseMesh(await readMesh(stl, "stl")), issues = describeIssues(a, [256, 256, 256]);
  // 210 mm is the smallest bed side among the printers we support, so everybody can make these.
  const fits = Math.min(a.size[0], a.size[1]) <= 210 && a.size[2] <= 210 && Math.max(a.size[0], a.size[1]) <= 220;
  const ok = m.status() === "NoError" && a.watertight && fits && !issues.some((i) => i.severity === "blocking");
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "BAD "} ${o.slug.padEnd(20)} ${a.size.map((v) => v.toFixed(1)).join(" x ").padEnd(24)} ${(a.volumeMm3 / 1000).toFixed(1).padStart(6)} cm3 ${String(a.triangles).padStart(7)} tris  shells ${a.shells} ${issues.map((i) => i.code).join(",")}`);
  if (out) writeFileSync(join(out, `${o.slug}.stl`), stl);
}
process.exit(bad ? 1 : 0);
