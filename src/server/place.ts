import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { PLACE_COOKIE, cookieOptions } from "./auth/cookies";
import { searchPlaces, type Place } from "./geo";
import type { Destination } from "./quotes/service";

const key = (p: Pick<Place, "suburb" | "state" | "postcode">) => `${p.suburb} ${p.state} ${p.postcode}`;

/** The suburb this browser shops from. Only the suburb is kept, never an exact location. */
export const getPlace = cache(async (): Promise<Destination | null> => {
  const raw = (await cookies()).get(PLACE_COOKIE)?.value;
  const p = raw ? (await searchPlaces(raw, 1))[0] : undefined;
  return p ? { ...p, precision: "locality" } : null;
});

export async function setPlace(p: Pick<Place, "suburb" | "state" | "postcode">): Promise<void> {
  (await cookies()).set(PLACE_COOKIE, key(p), cookieOptions(365));
}
