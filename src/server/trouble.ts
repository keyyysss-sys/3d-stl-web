import { describeError } from "../lib/describe-error";
import { humanCode } from "../lib/ids";

/** Logs what went wrong under a short code of its own. Whoever tells us about it can name that code, and we find the line. */
export function noted(msg: string, e: unknown, about: Record<string, string> = {}): string {
  const code = humanCode("E", 6);
  console.error(JSON.stringify({ level: "error", msg, code, ...about, error: describeError(e, true) }));
  return `If you tell us about this, please mention ${code}.`;
}
