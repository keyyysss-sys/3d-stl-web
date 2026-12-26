import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

/** The browser tests run against a production build with its own ports, database and file store. */
export const PORT = 3100;
export const WORKER_PORT = 3101;
export const BASE = `http://localhost:${PORT}`;

export const SERVER = process.env.E2E_POSTGRES_URL ?? "postgres://fettle:fettle@localhost:5432";
export const at = (database: string) => `${SERVER}/${database}`;

/** `prepare.ts` makes a database for each run and writes down its name here. */
export const RUN_FILE = resolve(".data/e2e-run.json");
const made: { database: string; storage: string } = existsSync(RUN_FILE) ? JSON.parse(readFileSync(RUN_FILE, "utf8")) : { database: "run_e2e_prepare_first", storage: resolve(".data/e2e") };
export const DATABASE = at(made.database);

/** For every demo account. They exist only in databases made by `scripts/seed-demo.ts`. */
export const PASSWORD = "local-demo-only";

/** Everything outside this machine is switched off, so a test can never reach a real customer, card or inbox. */
const OFFLINE = { STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRETS: "", RESEND_API_KEY: "", RESEND_WEBHOOK_SECRET: "", AUSPOST_API_KEY: "" };

/** `E2E_S3=http://127.0.0.1:7070` keeps the files in an S3 server on this machine, the way a site that runs in several places does. docs/ARCHITECTURE.md says how. */
const S3 = process.env.E2E_S3;
if (S3 && !["localhost", "127.0.0.1"].includes(new URL(S3).hostname)) throw new Error("The browser tests only use an S3 server on this machine");
const files = (folder: string): Record<string, string> => S3
  ? { STORAGE_DRIVER: "s3", S3_ENDPOINT: S3, S3_REGION: "ap-southeast-2", S3_BUCKET: basename(folder), S3_ACCESS_KEY_ID: "walks", S3_SECRET_ACCESS_KEY: "only-for-the-browser-tests" }
  : { STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: folder };

export const envFor = (database: string, storage: string) => ({
  ...OFFLINE,
  ...files(storage),
  NODE_ENV: "production",
  APP_URL: BASE,
  AUTH_SECRET: "browser-tests-only-not-a-real-secret-0123456789",
  DATABASE_URL: at(database),
  PAYMENTS: "simulated",
  ALLOW_SIMULATED_PAYMENTS: "local-only",
  SHOW_DEMO: "true",
  SUPPORT_EMAIL: "",
  NEXT_TELEMETRY_DISABLED: "1",
});
export const RUN_ENV = envFor(made.database, made.storage);
