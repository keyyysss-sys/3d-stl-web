/**
 * The visitor's address, for rate limits. Each proxy adds the address it heard from to the end of `x-forwarded-for`, so only the last
 * few entries come from machines we run. Anything further left may have been typed by the visitor.
 *
 * Some hosts write the address into a header of their own instead, over whatever a visitor put there. `header` names it.
 */
export function visitorAddress(h: Pick<Headers, "get">, o: { proxies: number; header?: string }): string {
  const named = o.header && h.get(o.header)?.trim();
  if (named) return named;
  const list = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.at(-o.proxies) ?? list[0] ?? "local";
}
