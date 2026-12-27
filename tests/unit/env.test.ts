import { afterEach, describe, expect, it, vi } from "vitest";
import { env, resetEnvForTests } from "@/server/env";

const KEYS = ["APP_URL", "AUTH_SECRET", "DATABASE_URL", "PAYMENTS", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRETS", "ALLOW_SIMULATED_PAYMENTS", "STORAGE_DRIVER", "S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "SUPPORT_EMAIL", "NEXT_PHASE"];
const LIVE = { APP_URL: "https://shop.example", AUTH_SECRET: "x".repeat(40), DATABASE_URL: "postgres://somewhere/fettle" };
const start = (set: Record<string, string>, mode = "production") => {
  vi.stubEnv("NODE_ENV", mode);
  for (const k of KEYS) vi.stubEnv(k, set[k] ?? "");
  resetEnvForTests();
  return env();
};
afterEach(() => { vi.unstubAllEnvs(); resetEnvForTests(); });

describe("starting for real", () => {
  it("names everything that is missing at once", () => {
    expect(() => start({})).toThrow("Refusing to start:\n  APP_URL must be set\n  AUTH_SECRET must be set\n  DATABASE_URL must be set");
    expect(() => start({ ...LIVE, STORAGE_DRIVER: "s3", S3_BUCKET: "files" })).toThrow("Refusing to start:\n  S3_ENDPOINT must be set\n  S3_ACCESS_KEY_ID must be set\n  S3_SECRET_ACCESS_KEY must be set");
    expect(start(LIVE).APP_URL).toBe("https://shop.example");
  });

  it("refuses the secret everybody can read in the code, and payments that move no money", () => {
    expect(() => start({ ...LIVE, AUTH_SECRET: "dev-only-secret-change-me-in-production-000000" })).toThrow(/a secret of your own/);
    expect(() => start({ ...LIVE, PAYMENTS: "simulated" })).toThrow(/refused in production/);
    expect(() => start({ ...LIVE, PAYMENTS: "stripe" })).toThrow(/needs STRIPE_SECRET_KEY/);
  });

  it("does not take money while nobody would hear that something went wrong with it", () => {
    const paying = { ...LIVE, PAYMENTS: "stripe", STRIPE_SECRET_KEY: "sk_test_made_up", STRIPE_WEBHOOK_SECRETS: "whsec_made_up" };
    expect(() => start(paying)).toThrow(/needs SUPPORT_EMAIL/);
    expect(start({ ...paying, SUPPORT_EMAIL: "help@shop.example" }).PAYMENTS).toBe("stripe");
  });

  it("needs nothing to try things out, or to build", () => {
    expect(start({}, "development").PAYMENTS).toBe("off");
    expect(start({ NEXT_PHASE: "phase-production-build" }).APP_URL).toBe("http://localhost:3000");
  });
});
