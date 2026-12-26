import { nearestPlace, searchPlaces } from "@/server/geo";
import { endpoint } from "@/server/http";

export const GET = (req: Request) => endpoint(req, async () => {
  const q = new URL(req.url).searchParams;
  const near = /^(-?\d{1,2}(?:\.\d+)?),(\d{1,3}(?:\.\d+)?)$/.exec(q.get("near") ?? "");
  const places = near ? [await nearestPlace({ lat: Number(near[1]), lng: Number(near[2]) })].filter((p) => !!p) : await searchPlaces((q.get("q") ?? "").slice(0, 80), 7);
  return places.map(({ suburb, state, postcode }) => ({ suburb, state, postcode }));
});
