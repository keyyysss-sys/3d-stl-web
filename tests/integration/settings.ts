export const TEST_ENV = {
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://fettle:fettle@localhost:5432/fettle_test",
  STORAGE_LOCAL_DIR: ".data/test-storage",
  PAYMENTS: "stripe",
  STRIPE_SECRET_KEY: "sk_test_integration",
  STRIPE_WEBHOOK_SECRET: "whsec_integration_platform",
  STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_integration_connect",
  STRIPE_API_BASE: "http://127.0.0.1:12111",
  RESEND_API_KEY: "",
  GOOGLE_MAPS_API_KEY: "",
  AUSPOST_API_KEY: "",
  SHOW_DEMO: "false",
};
