import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { TEST_ENV } from "./settings";

/** Rebuilds the test database from the real migrations and reference data, so tests cannot drift from them. */
export default function setup() {
  if (!/@(localhost|127\.0\.0\.1)[:/].*test/.test(TEST_ENV.DATABASE_URL)) throw new Error("Refusing to wipe a database that is not a local test database");
  rmSync(TEST_ENV.STORAGE_LOCAL_DIR, { recursive: true, force: true });
  const env = { ...process.env, ...TEST_ENV } as NodeJS.ProcessEnv;
  execFileSync("sh", ["scripts/reset-dev.sh"], { env, stdio: ["ignore", "ignore", "inherit"] });
  execFileSync("npm", ["run", "-s", "profiles"], { env, stdio: ["ignore", "ignore", "inherit"] });
}
