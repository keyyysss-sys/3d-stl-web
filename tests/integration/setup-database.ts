import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { globSync, readFileSync, rmSync } from "node:fs";
import pg from "pg";
import { TEST_ENV, WORKERS } from "./settings";

/**
 * Builds the test database from the real migrations and reference data, so tests cannot drift from
 * them, then copies it once per worker. The build is skipped when none of its inputs changed.
 */
export default async function setup() {
  const url = new URL(TEST_ENV.DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !/^\w*test\w*$/.test(name)) throw new Error("Refusing to wipe a database that is not a local test database");
  rmSync(TEST_ENV.STORAGE_LOCAL_DIR, { recursive: true, force: true });

  const inputs = globSync(["db/migrations/**/*.sql", "db/reference/*", "scripts/{migrate,seed-reference,build-profiles}.ts", "scripts/reset-dev.sh", "src/server/slicing/{manifest,orca}.ts"]).sort();
  const hash = inputs.reduce((h, f) => h.update(f).update(readFileSync(f)), createHash("sha256")).digest("hex");
  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
  await admin.connect();
  try {
    const { rows: [built] } = await admin.query("select shobj_description(oid, 'pg_database') as hash from pg_database where datname = $1", [name]);
    if (built?.hash !== hash) {
      const env = { ...process.env, ...TEST_ENV } as NodeJS.ProcessEnv;
      execFileSync("sh", ["scripts/reset-dev.sh"], { env, stdio: ["ignore", "ignore", "inherit"] });
      execFileSync("npm", ["run", "-s", "profiles"], { env, stdio: ["ignore", "ignore", "inherit"] });
      await admin.query(`comment on database ${name} is '${hash}'`);
    }
    for (let n = 1; n <= WORKERS; n++) {
      await admin.query(`drop database if exists ${name}_w${n} with (force)`);
      await admin.query(`create database ${name}_w${n} template ${name}`);
    }
  } finally {
    await admin.end();
  }
}
