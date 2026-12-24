/**
 * The visitor's address, for rate limits. Each proxy adds the address it heard from to the end of the list, so
 * only the last few entries come from machines we run. Anything further left may have been typed by the visitor.
 */
export function visitorAddress(forwarded: string | null, proxies: number): string {
  const list = (forwarded ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.at(-proxies) ?? list[0] ?? "local";
}
