/**
 * Bundles the worker and the release steps into `dist/`, and puts the packages that carry native code or
 * WebAssembly beside them. A worker machine needs `dist/`, the slicer and nothing else from npm.
 */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { build } from "esbuild";

const beside = ["sharp", "occt-import-js", "manifold-3d"];
const scripts = ["migrate", "seed-reference", "build-profiles", "publish-originals", "grant-role", "close-account"];

await build({
  entryPoints: ["worker/index.ts", "worker/analyse-child.ts", ...scripts.map((s) => `scripts/${s}.ts`)],
  entryNames: "[name]",
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: [...beside, "pg-native"],
  // Some packages still call require().
  banner: { js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);' },
  logLevel: "warning",
});

const brought = new Set();
function bring(name) {
  const from = `node_modules/${name}`;
  if (brought.has(name) || !existsSync(`${from}/package.json`)) return;
  brought.add(name);
  cpSync(from, `dist/${from}`, { recursive: true });
  const { dependencies, optionalDependencies } = JSON.parse(readFileSync(`${from}/package.json`, "utf8"));
  Object.keys({ ...dependencies, ...optionalDependencies }).forEach(bring);
}
beside.forEach(bring);
