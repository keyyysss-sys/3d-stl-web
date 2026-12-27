import { resolve } from "node:path";

export const WORKERS = 4;

/** The three destinations a live site has: our own payments, account updates, and makers' payouts. */
export const SIGNED_BY = { platform: "whsec_integration_platform", accounts: "whsec_integration_accounts", connect: "whsec_integration_connect" };

export const TEST_ENV = {
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://fettle:fettle@localhost:5432/fettle_test",
  STORAGE_LOCAL_DIR: ".data/test-storage",
  PAYMENTS: "stripe",
  STRIPE_SECRET_KEY: "sk_test_integration",
  STRIPE_WEBHOOK_SECRETS: "whsec_integration_platform, whsec_integration_accounts,whsec_integration_connect",
  RESEND_API_KEY: "",
  AUSPOST_API_KEY: "",
  SHOW_DEMO: "false",
  ANALYSE_CHILD: resolve(".data/test-storage/tools/analyse-child.js"),
  ORCA_BIN: resolve(".data/test-storage/tools/orca"),
};
/** The slicer itself. `ORCA_BIN` above is a script that asks it once for each part and set of settings. */
export const SLICER = process.env.ORCA_BIN || "/opt/orcaslicer/bin/orca-slicer";

/** What must differ between test workers so they cannot trip over each other. */
export const workerEnv = (n: number) => {
  const slot = ((n - 1) % WORKERS) + 1;
  return { DATABASE_URL: `${TEST_ENV.DATABASE_URL}_w${slot}`, STORAGE_LOCAL_DIR: `${TEST_ENV.STORAGE_LOCAL_DIR}/w${slot}`, STRIPE_API_BASE: `http://127.0.0.1:${12110 + slot}` };
};
