/**
 * Gets ready for the browser tests: a production build, and a database and file store holding the reference
 * data, our own designs and the demo people, with prices from real slicer runs. The slicing takes a few minutes,
 * so the result is kept as a template, named after everything it was made from.
 *
 * Nothing is ever deleted. Each run gets its own copy of the template, and files are only added to the store.
 * `E2E_SKIP_BUILD=1` reuses the last build.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";
import { at, BASE, envFor, PASSWORD, RUN_FILE, SERVER } from "./settings";

const say = (s: string) => console.log(`[prepare] ${s}`);
if (!["localhost", "127.0.0.1"].includes(new URL(SERVER).hostname)) throw new Error("The browser tests only use a database server on this machine");
const run = (cmd: string, args: string[], env: object) => execFileSync(cmd, args, { env: { ...process.env, ...env } as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "inherit"] });

// Everything that decides what the template holds.
const inputs = globSync([
  "db/migrations/**/*.sql", "db/reference/*", "scripts/{build-profiles,publish-originals,seed-demo,seed-reference}.ts", "scripts/originals/*.ts",
  "src/server/slicing/{manifest,orca,service}.ts", "src/server/mesh/*.ts", "src/server/people/*.ts", "src/server/catalogue/prices.ts", "e2e/prepare.ts",
]).sort();
const key = inputs.reduce((h, f) => h.update(f).update(readFileSync(f)), createHash("sha256")).digest("hex").slice(0, 10);
const storage = resolve(`.data/e2e-${key}`);

const admin = new pg.Client({ connectionString: at("postgres") });
await admin.connect();
try {
  const { rows } = await admin.query<{ name: string; note: string | null }>("select datname as name, shobj_description(oid, 'pg_database') as note from pg_database where datname like 'fettle\\_e2e%'");
  const tries = rows.filter((r) => r.name.startsWith(`fettle_e2e_t${key}`));
  let template = tries.find((r) => r.note === "ready")?.name;
  if (!template) {
    // An earlier attempt may have been stopped half way, so never build on top of one.
    template = `fettle_e2e_t${key}_${tries.length}`;
    say(`making the template database ${template}`);
    const env = { ...envFor(template, storage), NODE_ENV: "development", DEMO_PASSWORD: PASSWORD, WORKER_CONCURRENCY: "4" };
    await admin.query(`create database ${template}`);
    mkdirSync(storage, { recursive: true });
    for (const script of ["db:migrate", "db:seed", "profiles", "originals:publish", "demo:seed"]) run("npm", ["run", "-s", script], env);
    await sliceEverything(template, env);
    await admin.query(`comment on database ${template} is 'ready'`);
  }
  const mine = `fettle_e2e_run_${Date.now().toString(36)}`;
  await admin.query(`create database ${mine} template ${template}`);
  writeFileSync(RUN_FILE, JSON.stringify({ database: mine, storage }));
  say(`this run uses the database ${mine}`);
  const old = rows.filter((r) => r.name.startsWith("fettle_e2e_run_"));
  if (old.length > 5) say(`${old.length} databases from earlier runs are still on this machine. Remove any you do not need with dropdb.`);
} finally {
  await admin.end();
}

if (!process.env.E2E_SKIP_BUILD) {
  say("building");
  const env = envFor("none", storage);
  // The build must never need a database, so it is pointed at one that does not exist.
  run("npm", ["run", "-s", "build"], { ...env, DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", APP_URL: BASE });
  run("npm", ["run", "-s", "build:worker"], env);
}
say("done");

/** Runs the real worker until nothing is waiting. */
async function sliceEverything(name: string, env: object) {
  const db = new pg.Client({ connectionString: at(name) });
  await db.connect();
  // The tests must not depend on another organisation's server being up.
  await db.query("update design_sources set enabled = false where kind = 'git'");
  const worker = spawn("npx", ["tsx", "worker/index.ts"], { env: { ...process.env, ...env } as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "inherit"], detached: true });
  try {
    for (let last = -1; ;) {
      const { rows: [{ left, dead }] } = await db.query("select count(*) filter (where status in ('queued', 'running'))::int as left, count(*) filter (where status = 'dead')::int as dead from jobs");
      if (left === 0) { if (dead) throw new Error(`${dead} jobs gave up while making the template`); break; }
      if (left !== last) say(`${left} slicer runs to go`);
      last = left;
      await sleep(5000);
    }
  } finally {
    process.kill(-worker.pid!, "SIGTERM");
    await new Promise((r) => worker.once("exit", r));
    await db.end();
  }
}
