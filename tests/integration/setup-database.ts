import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { build } from "esbuild";
import pg from "pg";
import { SLICER, TEST_ENV, WORKERS } from "./settings";

/** The same bundle of the program that reads 3D files as the worker ships. Starting it from the source takes four times as long. */
const bundleChild = () => build({
  entryPoints: ["worker/analyse-child.ts"], outfile: TEST_ENV.ANALYSE_CHILD, bundle: true, platform: "node", target: "node22", format: "esm", external: ["occt-import-js"], logLevel: "warning",
  banner: { js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);' },
});

/**
 * Most tests need a price for the same few parts. The real slicer works each one out once in a run, and after that its own answer is
 * handed out again. The key is everything it reads. Whatever fails is never kept.
 */
const SLICE_ONCE = `#!/bin/sh
kept="$(dirname "$0")/slices/$( (cat part.stl machine.json process.json filament.json; echo "$*" | sed "s#$(pwd)##g") | sha256sum | cut -c1-40)"
if [ -d "$kept" ]; then cp "$kept"/* out/; exit 0; fi
"${SLICER}" "$@"
code=$?
if [ $code = 0 ] && [ -f out/result.json ]; then cp -r out "$kept.$$" && mv -T "$kept.$$" "$kept" 2>/dev/null; fi
exit $code
`;

/**
 * Builds the test database from the real migrations and reference data, so tests cannot drift from
 * them, then copies it once per worker. The build is skipped when none of its inputs changed.
 */
export default async function setup() {
  const url = new URL(TEST_ENV.DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !/^\w*test\w*$/.test(name)) throw new Error("Refusing to wipe a database that is not a local test database");
  rmSync(TEST_ENV.STORAGE_LOCAL_DIR, { recursive: true, force: true });
  mkdirSync(`${dirname(TEST_ENV.ORCA_BIN)}/slices`, { recursive: true });
  writeFileSync(TEST_ENV.ORCA_BIN, SLICE_ONCE, { mode: 0o755 });
  const bundled = bundleChild();

  const inputs = globSync(["db/migrations/**/*.sql", "db/reference/*", "scripts/{migrate,seed-reference,build-profiles}.ts", "scripts/reset-dev.sh", "src/server/slicing/{manifest,orca}.ts"]).sort();
  const hash = inputs.reduce((h, f) => h.update(f).update(readFileSync(f)), createHash("sha256")).digest("hex");
  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
  await admin.connect();
  try {
    const { rows: [built] } = await admin.query("select shobj_description(oid, 'pg_database') as hash from pg_database where datname = $1", [name]);
    if (built?.hash !== hash) {
      const env = { ...process.env, ...TEST_ENV, ORCA_BIN: SLICER } as NodeJS.ProcessEnv;
      execFileSync("sh", ["scripts/reset-dev.sh"], { env, stdio: ["ignore", "ignore", "inherit"] });
      execFileSync("npm", ["run", "-s", "profiles"], { env, stdio: ["ignore", "ignore", "inherit"] });
      await admin.query(`comment on database ${name} is '${hash}'`);
    }
    for (let n = 1; n <= WORKERS; n++) {
      const mine = `${name}_w${n}`;
      // Not `with (force)`: that fails whenever autovacuum happens to be at work in there. A plain drop asks autovacuum to stop.
      await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and usename = current_user", [mine]);
      await admin.query(`drop database if exists ${mine}`);
      await admin.query(`create database ${mine} template ${name}`);
      // Nobody needs this data after a power cut.
      await admin.query(`alter database ${mine} set synchronous_commit = off`);
    }
    await bundled;
  } finally {
    await admin.end();
  }
}
