import type { Reporter } from "@playwright/test/reporter";

/** Fails the run when the site or the worker logged an error, even if every page looked right to the browser. */
export default class CleanLog implements Reporter {
  private errors = new Map<string, number>();

  onStdErr(chunk: string | Buffer) {
    for (const line of String(chunk).split("\n")) if (/^\[(site|worker)\]/.test(line) && /\b\w*Error: |"level":"error"/.test(line)) this.errors.set(line.trim(), (this.errors.get(line.trim()) ?? 0) + 1);
  }

  onEnd() {
    if (!this.errors.size) return;
    console.log(`\nFailed: errors in the log.\n${[...this.errors].map(([line, times]) => `  ${times} × ${line.slice(0, 300)}`).join("\n")}`);
    return Promise.resolve({ status: "failed" as const });
  }
}
