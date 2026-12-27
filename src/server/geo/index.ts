import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { noNul } from "../../lib/typed";
import { db, schema } from "../db";
import type { State } from "../delivery/calendar";
import { env } from "../env";

export type Point = { lat: number; lng: number };
/** "address" is for a street-address lookup, if one is ever connected. See docs/INTEGRATIONS.md. */
export type Precision = "address" | "device" | "locality";
export type Place = Point & { suburb: string; state: State; postcode: string };

/** Longer than any suburb with its state and postcode. The words may come from a cookie, and the pattern below takes far too long over 15 KB of commas. */
const LONGEST = 80;

/** Suburbs by name or postcode, best match first. */
export async function searchPlaces(q: string, limit = 8): Promise<Place[]> {
  const text = noNul(q.slice(0, LONGEST)).trim().toLowerCase().replace(/[%_\\]/g, "");
  if (text.length < 2) return [];
  const [, name, state, code] = /^(.*?)(?:[\s,]+(nsw|vic|qld|sa|wa|tas|nt|act))?(?:[\s,]+(\d{4}))?$/.exec(text) ?? [];
  const l = schema.localities;
  const rows = await db.select().from(l).where(
    /^\d{2,4}$/.test(text)
      ? sql`${l.postcode} like ${`${text}%`}`
      : sql`lower(${l.name}) like ${`${name.trim()}%`} ${state ? sql`and ${l.state} = ${state.toUpperCase()}` : sql``} ${code ? sql`and ${l.postcode} = ${code}` : sql``}`,
  ).orderBy(sql`lower(${l.name}) = ${name.trim()} desc, length(${l.name}), ${l.name}, ${l.postcode}`).limit(limit);
  return rows.map((r) => ({ suburb: r.name, state: r.state, postcode: r.postcode, lat: r.lat, lng: r.lng }));
}

export async function nearestPlace(p: Point): Promise<Place | null> {
  const l = schema.localities;
  const [r] = await db.select().from(l).orderBy(sql`power(${l.lat} - ${p.lat}, 2) + power((${l.lng} - ${p.lng}) * cos(radians(${p.lat})), 2)`).limit(1);
  // Outside Australia the nearest suburb would be nonsense.
  if (!r || distanceKm(p, r) > 300) return null;
  return { suburb: r.name, state: r.state, postcode: r.postcode, lat: r.lat, lng: r.lng };
}

export function distanceKm(a: Point, b: Point): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The middle of a suburb. Null when the suburb and the postcode do not belong together. */
export async function suburbPoint(a: { suburb: string; state: string; postcode: string }): Promise<Point | null> {
  const [p] = await searchPlaces(`${a.suburb} ${a.state} ${a.postcode}`, 1);
  return p ? { lat: p.lat, lng: p.lng } : null;
}

/**
 * The point we show the public: 300 to 700 metres from the real one, in a direction only the server
 * can work out. It never changes, so repeated searches cannot average it away.
 */
export function publicPoint(makerId: string, p: Point): Point {
  const h = createHmac("sha256", env().AUTH_SECRET).update(`location:${makerId}`).digest();
  const angle = (h.readUInt32BE(0) / 2 ** 32) * 2 * Math.PI;
  const metres = 300 + (h.readUInt32BE(4) / 2 ** 32) * 400;
  const lat = p.lat + (metres * Math.cos(angle)) / 111_320;
  const lng = p.lng + (metres * Math.sin(angle)) / (111_320 * Math.cos((p.lat * Math.PI) / 180));
  return { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
}
