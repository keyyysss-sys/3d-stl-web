/** Puts pictures, styles and scripts beside the standalone server, so `.next/standalone` holds everything the site needs to run. */
import { cpSync } from "node:fs";

for (const [from, to] of [["public", ".next/standalone/public"], [".next/static", ".next/standalone/.next/static"]]) cpSync(from, to, { recursive: true });
