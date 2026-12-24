const AUD = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" });
const AUD_WHOLE = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });

export const money = (cents: number) => AUD.format(cents / 100).replace("-", "\u2212");
/** Drops the cents when there are none, for rates and starting prices. */
export const moneyShort = (cents: number) => (cents % 100 === 0 ? AUD_WHOLE : AUD).format(cents / 100);

const DAY = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const DAY_LONG = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** `2027-02-04` to `Thu 4 Feb`. */
export const day = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`)).replace(",", "");
export const dayLong = (d: string) => DAY_LONG.format(new Date(`${d}T00:00:00Z`)).replace(",", "");
export const dayRange = (from: string, to: string) => (from === to ? day(from) : `${day(from)} to ${day(to)}`);

const WHEN = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney" });
export const when = (d: Date | string) => WHEN.format(new Date(d));
const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });
export const date = (d: Date | string) => DATE.format(new Date(d));

const DAY_MONTH = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Sydney" });
export const dayMonth = (d: Date | string) => DAY_MONTH.format(new Date(d));

export function duration(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

export const grams = (g: number) => (g < 10 ? `${g.toFixed(1)} g` : `${Math.round(g)} g`);
export const mm = (n: number) => (n >= 100 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, ""));
export const size = (x: number, y: number, z: number) => `${mm(x)} × ${mm(y)} × ${mm(z)} mm`;
/** Never more precise than the offset we apply to makers' locations. */
export const km = (d: number) => (d < 1.5 ? "About 1 km" : d < 20 ? `${Math.round(d)} km` : `${(Math.round(d / 5) * 5).toLocaleString("en-AU")} km`);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;
export const fileSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
