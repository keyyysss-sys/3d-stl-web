/** With IPv6 one home has more addresses than anybody could count, and the first half is what they share. */
function home(a: string): string {
  if (!a.includes(":")) return a;
  const four = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (four) return four[1];
  const [left, right] = a.toLowerCase().split("::").map((s) => (s ? s.split(":") : []));
  return [...left, ...Array<string>(Math.max(0, 8 - left.length - (right?.length ?? 0))).fill("0"), ...(right ?? [])].slice(0, 4).join(":");
}

/**
 * The visitor's address, for rate limits. Each proxy adds the address it heard from to the end of `x-forwarded-for`, so only the last
 * few entries come from machines we run. Anything further left may have been typed by the visitor.
 *
 * Some hosts write the address into a header of their own instead, over whatever a visitor put there. `header` names it.
 */
export function visitorAddress(h: Pick<Headers, "get">, o: { proxies: number; header?: string }): string {
  const named = o.header && h.get(o.header)?.trim();
  if (named) return home(named);
  const list = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return home(list.at(-o.proxies) ?? list[0] ?? "local");
}
