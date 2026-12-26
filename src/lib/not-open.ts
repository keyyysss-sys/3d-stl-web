import { BRAND } from "../config";

/**
 * What everybody sees while the site lacks a setting it cannot run without. It says which, so whoever is setting it up does not
 * have to go through logs. It is shown where the rest of the site cannot be loaded, so it brings its own styles.
 */
export const notOpenYet = (missing: string[]): string => `<!doctype html>
<html lang="en-AU">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${BRAND.name} is not open yet</title>
<style>
  body { margin: 0; min-height: 100vh; color: #000; background: #0f5c47 repeating-linear-gradient(90deg, transparent 0 23px, rgb(223 233 168 / .2) 23px 24px); font: 18px/1.5 Arial, sans-serif }
  main { box-sizing: border-box; width: calc(100% - 32px); max-width: 640px; margin: 12vh auto; padding: 40px 32px; background: #fff; border-radius: 4px; box-shadow: 1px 2px 3px rgb(0 0 0 / .3), 5px 7px 12px rgb(0 0 0 / .22) }
  h1 { margin: 0; font-size: 40px; line-height: 1.05 }
  h2 { margin: 40px 0 0; font-size: 22px; line-height: 1.2 }
  li { margin: 4px 0 }
  code { font: 16px/1.5 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere }
</style>
<main>
  <h1>${BRAND.name} is not open yet</h1>
  <p>We are still setting it up. Please come back later.</p>
  <h2>If you are the one setting it up</h2>
  <p>This copy of the site cannot start without these settings:</p>
  <ul>${missing.map((m) => `<li><code>${m}</code></li>`).join("")}</ul>
  <p>Add them where the site is hosted, then deploy it again. In the code, <code>.env.example</code> explains each one, and <code>docs/RUNBOOK.md</code> says what else the marketplace needs.</p>
</main>
`;
