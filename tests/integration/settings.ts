export const WORKERS = 4;

export const TEST_ENV = {
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://fettle:fettle@localhost:5432/fettle_test",
  STORAGE_LOCAL_DIR: ".data/test-storage",
  PAYMENTS: "stripe",
  STRIPE_SECRET_KEY: "sk_test_integration",
  STRIPE_WEBHOOK_SECRET: "whsec_integration_platform",
  STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_integration_connect",
  RESEND_API_KEY: "",
  GOOGLE_MAPS_API_KEY: "",
  AUSPOST_API_KEY: "",
  SHOW_DEMO: "false",
};

/** What must differ between test workers so they cannot trip over each other. */
export const workerEnv = (n: number) => {
  const slot = ((n - 1) % WORKERS) + 1;
  return { DATABASE_URL: `${TEST_ENV.DATABASE_URL}_w${slot}`, STORAGE_LOCAL_DIR: `${TEST_ENV.STORAGE_LOCAL_DIR}/w${slot}`, STRIPE_API_BASE: `http://127.0.0.1:${12110 + slot}` };
};
