/**
 * Error text that is safe to log or store. Database errors carry the values of the failed query,
 * which can be a customer's name, address or email, so those are replaced by the cause alone.
 */
export function describeError(e: unknown, withStack = false): string {
  if (!(e instanceof Error)) return String(e).slice(0, 500);
  if (e.message.startsWith("Failed query:")) {
    const table = /(?:into|update|from) "?(\w+)"?/i.exec(e.message)?.[1];
    const cause = e.cause instanceof Error ? e.cause.message.split("\n")[0] : "unknown cause";
    const where = withStack ? (e.stack?.split("\n").filter((l) => /^\s+at .*\/(src|worker|dist)\//.test(l)).slice(0, 4).join("\n") ?? "") : "";
    return `Database error${table ? ` on ${table}` : ""}: ${cause}${where ? `\n${where}` : ""}`.slice(0, 1500);
  }
  // Node only says "fetch failed" and keeps the reason, an address it could not find or a refused connection, underneath.
  const why = e.message === "fetch failed" && e.cause instanceof Error ? e.cause.message || String((e.cause as NodeJS.ErrnoException).code ?? "") : "";
  const message = why ? `Could not connect: ${why}` : e.message;
  if (!withStack || !e.stack) return message.slice(0, 1500);
  return (why ? [message, ...e.stack.split("\n").filter((l) => /^\s+at /.test(l))].join("\n") : e.stack).slice(0, 1500);
}
