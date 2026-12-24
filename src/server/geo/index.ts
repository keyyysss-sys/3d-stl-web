import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, schema } from "../db";
import type { State } from "../delivery/calendar";
import { env } from "../env";

export type Point = { lat: number; lng: number };
export type Precision = "address" | "device" | "locality";
export type Place = Point & { suburb: string; state: State; postcode: string };

/** Suburbs by name or postcode, best match first. */
export async function searchPlaces(q: string, limit = 8): Promise<Place[]> {
  const text = q.trim().toLowerCase().replace(/[%_\\]/g, "");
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

type Address = { line1?: string; suburb: string; state: string; postcode: string };

/**
 * Street-level coordinates when a Google key is configured. Without one this returns the
 * suburb's own point and says so, rather than passing a guess off as an address.
 */
export async function geocode(a: Address): Promise<(Point & { precision: Precision }) | null> {
  const key = env().GOOGLE_MAPS_API_KEY;
  if (key && a.line1) {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.search = new URLSearchParams({ address: `${a.line1}, ${a.suburb} ${a.state} ${a.postcode}`, components: "country:AU", region: "au", key }).toString();
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) }).then((x) => x.json() as Promise<{ status: string; results: { geometry: { location: Point; location_type: string } }[] }>).catch(() => null);
    const hit = r?.status === "OK" ? r.results[0] : undefined;
    if (hit) return { ...hit.geometry.location, precision: hit.geometry.location_type === "APPROXIMATE" ? "locality" : "address" };
  }
  const places = await searchPlaces(`${a.suburb} ${a.state} ${a.postcode}`, 1);
  return places[0] ? { lat: places[0].lat, lng: places[0].lng, precision: "locality" } : null;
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
