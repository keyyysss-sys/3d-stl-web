import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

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
const OFFLINE = { STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", STRIPE_CONNECT_WEBHOOK_SECRET: "", RESEND_API_KEY: "", RESEND_WEBHOOK_SECRET: "", GOOGLE_MAPS_API_KEY: "", AUSPOST_API_KEY: "", STORAGE_DRIVER: "local" };

export const envFor = (database: string, storage: string) => ({
  ...OFFLINE,
  NODE_ENV: "production",
  APP_URL: BASE,
  AUTH_SECRET: "browser-tests-only-not-a-real-secret-0123456789",
  DATABASE_URL: at(database),
  STORAGE_LOCAL_DIR: storage,
  PAYMENTS: "simulated",
  ALLOW_SIMULATED_PAYMENTS: "local-e2e",
  SHOW_DEMO: "true",
  SUPPORT_EMAIL: "",
  NEXT_TELEMETRY_DISABLED: "1",
});
export const RUN_ENV = envFor(made.database, made.storage);
