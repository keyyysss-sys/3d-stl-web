import { TEST_ENV, workerEnv } from "./settings";
Object.assign(process.env, TEST_ENV, workerEnv(Number(process.env.VITEST_POOL_ID ?? 1)));
