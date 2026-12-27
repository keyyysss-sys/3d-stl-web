/** Puts pictures, styles, scripts and the start files beside the standalone server, so `.next/standalone` holds everything the site needs to run. */
import { cpSync } from "node:fs";

for (const [from, to] of [["public", ".next/standalone/public"], [".next/static", ".next/standalone/.next/static"], ...["serve.mjs", "ready.mjs"].map((f) => [`scripts/${f}`, `.next/standalone/${f}`])]) cpSync(from, to, { recursive: true });
