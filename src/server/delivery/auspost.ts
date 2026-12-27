import { describeError } from "../../lib/describe-error";
import { env } from "../env";
import type { Parcel } from "./parcel";

export type AusPostService = { code: string; name: string; priceCents: number; transit: { min: number; max: number } | null };

const BASE = "https://digitalapi.auspost.com.au/postage/parcel/domestic";
const WANTED = ["AUS_PARCEL_REGULAR", "AUS_PARCEL_EXPRESS"];
type Listed = { code: string; name: string };
const cache = new Map<string, { at: number; value: AusPostService[] }>();

export const auspostEnabled = () => !!env().AUSPOST_API_KEY;

/** "Delivered in 2-4 business days" becomes 2 and 4. Anything else means we do not claim a date. */
export function parseTransit(text: string | undefined): { min: number; max: number } | null {
  const range = /(\d+)\s*(?:-|to)\s*(\d+)\s*business day/i.exec(text ?? "");
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const single = /(\d+)\s*business day/i.exec(text ?? "") ?? (/next business day/i.test(text ?? "") ? ["", "1"] : null);
  return single ? { min: Number(single[1]), max: Number(single[1]) } : null;
}

async function ask(key: string, path: string, params: Record<string, string>) {
  const r = await fetch(`${BASE}/${path}.json?${new URLSearchParams(params)}`, { headers: { "AUTH-KEY": key }, signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`Australia Post returned ${r.status}`);
  return r.json();
}

/** Asks what it can do with an ordinary parcel from Sydney to Melbourne. Null when it answers, or else what went wrong. For staff, because customers are simply offered the makers' own prices then. */
export async function auspostTrouble(): Promise<string | null> {
  try {
    const { services } = (await ask(env().AUSPOST_API_KEY ?? "", "service", { from_postcode: "2000", to_postcode: "3000", length: "20", width: "15", height: "10", weight: "0.5" })) as { services?: { service?: Listed | Listed[] } };
    return [services?.service].flat().some((s) => s && WANTED.includes(s.code)) ? null : "Its answer had none of the services we offer.";
  } catch (e) {
    return describeError(e);
  }
}

/** Live Australia Post prices. Returns nothing without a key or when the service is down, never a made-up figure. */
export async function auspostRates(from: string, to: string, p: Parcel): Promise<AusPostService[]> {
  const key = env().AUSPOST_API_KEY;
  if (!key || p.grams > 22_000 || p.lengthMm > 1050) return [];
  const cm = (mm: number) => String(Math.ceil(mm / 10));
  const params = { from_postcode: from, to_postcode: to, length: cm(p.lengthMm), width: cm(p.widthMm), height: cm(p.heightMm), weight: (p.grams / 1000).toFixed(3) };
  const cacheKey = Object.values(params).join("|");
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.value;
  const get = (path: string, extra: Record<string, string> = {}) => ask(key, path, { ...params, ...extra });
  try {
    const list = (await get("service")) as { services: { service: Listed | Listed[] } };
    // Their answers are made from XML, where a list of one is not a list.
    const value = (await Promise.all([list.services.service].flat().filter((s) => WANTED.includes(s.code)).map(async (s) => {
      const c = (await get("calculate", { service_code: s.code })) as { postage_result: { total_cost: string; delivery_time?: string } };
      const priceCents = Math.round(Number(c.postage_result.total_cost) * 100);
      return priceCents > 0 ? { code: s.code, name: s.name, priceCents, transit: parseTransit(c.postage_result.delivery_time) } : null;
    }))).filter((x): x is AusPostService => !!x);
    if (cache.size > 5000) cache.clear();
    cache.set(cacheKey, { at: Date.now(), value });
    return value;
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", msg: "auspost rates unavailable", error: describeError(e) }));
    return [];
  }
}
