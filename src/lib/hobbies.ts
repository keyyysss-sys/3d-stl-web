/**
 * What people are into. One fixed list, so a design, a maker and a customer mean the same thing by the same word.
 * `name` finishes the sentence "into …", and `makes` says what gets printed for it.
 */
export const HOBBIES = [
  { id: "bikes", name: "bikes", makes: "Light mounts, cable guides, axle spacers, and the small caps that always go missing." },
  { id: "boats", name: "boats and fishing", makes: "Rod rests, hose clips, cleat covers and tackle trays." },
  { id: "camping", name: "camping", makes: "Pole clips, lantern hooks, spare buckles and stove feet." },
  { id: "cameras", name: "cameras", makes: "Lens caps, filter cases, tripod plates and adapters for old lenses." },
  { id: "cars", name: "cars and motorbikes", makes: "Trim clips, gauge mounts, switch blanks, and parts the wrecker never has." },
  { id: "cooking", name: "cooking", makes: "Bag clips, drawer dividers, hooks, and knobs for old cupboards." },
  { id: "costumes", name: "costumes and props", makes: "Badges, buckles, helmet parts and armour, ready to sand and paint." },
  { id: "craft", name: "sewing and craft", makes: "Bobbin cases, thread stands, stamps and quilting guides." },
  { id: "rc", name: "drones and RC", makes: "Arms, motor mounts, body posts and battery trays." },
  { id: "electronics", name: "electronics", makes: "Cases, cable combs, knobs, spacers and keyboard parts." },
  { id: "fixing", name: "fixing things", makes: "Gears, feet, clips and knobs for things nobody sells parts for." },
  { id: "gardening", name: "gardening", makes: "Planters, labels, hose clips and drip fittings." },
  { id: "models", name: "model making", makes: "Station buildings, wagons, figures, stands and paint racks." },
  { id: "music", name: "music", makes: "Amp knobs, pedal parts, stand feet and headphone hooks." },
  { id: "houses", name: "old houses", makes: "Mouldings, vent covers and window parts in sizes nobody stocks." },
  { id: "space", name: "space", makes: "Spacecraft, rovers and pieces of the Moon, from NASA’s own files." },
  { id: "games", name: "tabletop games", makes: "Box inserts, token trays, terrain and dice towers." },
  { id: "woodwork", name: "woodwork", makes: "Jigs, clamp knobs, dust fittings and drill guides." },
] as const;

export type HobbyId = (typeof HOBBIES)[number]["id"];
export type Hobby = (typeof HOBBIES)[number];
export const HOBBY_IDS = HOBBIES.map((h) => h.id) as [HobbyId, ...HobbyId[]];
/** Enough to say who somebody is, few enough to fit on a name tag. */
export const MOST_HOBBIES = 5;

export const hobby = (id: string | null | undefined): Hobby | null => HOBBIES.find((h) => h.id === id) ?? null;
/** The ones we still list, in the order somebody chose them. */
export const hobbiesOf = (ids: readonly string[]): Hobby[] => ids.flatMap((id) => hobby(id) ?? []);
/** What follows each of them in a sentence. A name with an "and" of its own needs a comma before the last: "cameras, and sewing and craft". */
export const joined = (all: readonly Hobby[], i: number): string =>
  i === all.length - 1 ? "" : i < all.length - 2 ? ", " : all.some((h) => h.name.includes(" and ")) ? ", and " : " and ";
/** "gardening, bikes and fixing things". */
export const intoText = (ids: readonly string[]): string => hobbiesOf(ids).map((h, i, all) => h.name + joined(all, i)).join("");
/** Drones and RC keeps its capitals, everything else starts with one. */
export const asTitle = (h: Hobby): string => h.name.charAt(0).toUpperCase() + h.name.slice(1);
