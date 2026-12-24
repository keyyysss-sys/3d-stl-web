import Holidays from "date-holidays";

export type State = "NSW" | "VIC" | "QLD" | "SA" | "WA" | "TAS" | "NT" | "ACT";

/** Calendar dates travel as `YYYY-MM-DD` strings, so no time zone can shift them. */
export type Day = string;

const ZONES: Record<State, string> = {
  NSW: "Australia/Sydney", ACT: "Australia/Sydney", VIC: "Australia/Melbourne", TAS: "Australia/Hobart",
  QLD: "Australia/Brisbane", SA: "Australia/Adelaide", NT: "Australia/Darwin", WA: "Australia/Perth",
};

export const zoneFor = (state: State) => ZONES[state];

/** The date and hour on the wall in that state. */
export function localClock(now: Date, state: State): { day: Day; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: ZONES[state], year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

const DAY_MS = 86_400_000;
const parse = (d: Day) => Date.parse(`${d}T00:00:00Z`);
export const weekday = (d: Day) => new Date(parse(d)).getUTCDay();
export const addDays = (d: Day, n: number): Day => new Date(parse(d) + n * DAY_MS).toISOString().slice(0, 10);

const cache = new Map<string, Set<Day>>();
/** State public holidays, including the substitute days when one lands on a weekend. */
export function publicHolidays(state: State, year: number): Set<Day> {
  const key = `${state}-${year}`;
  let set = cache.get(key);
  if (!set) {
    set = new Set(new Holidays("AU", state).getHolidays(year).filter((h) => h.type === "public").map((h) => h.date.slice(0, 10)));
    cache.set(key, set);
  }
  return set;
}

export const isHoliday = (d: Day, state: State) => publicHolidays(state, Number(d.slice(0, 4))).has(d);

const CARRIER_DAYS = [1, 2, 3, 4, 5];
export function isWorkday(d: Day, state: State, workdays: readonly number[]): boolean {
  return workdays.includes(weekday(d)) && !isHoliday(d, state);
}

/** Moves forward to the nth working day after `from`. Zero lands on `from` itself, or the next working day. */
export function addWorkdays(from: Day, n: number, state: State, workdays: readonly number[] = CARRIER_DAYS): Day {
  let d = from;
  for (let guard = 0; !isWorkday(d, state, workdays); guard++) {
    if (guard > 60) throw new Error("No working days found");
    d = addDays(d, 1);
  }
  for (let left = n, guard = 0; left > 0; guard++) {
    if (guard > 1500) throw new Error("Too many working days");
    d = addDays(d, 1);
    if (isWorkday(d, state, workdays)) left--;
  }
  return d;
}

export type MakerHours = { state: State; workdays: readonly number[]; cutoffHour: number; handlingDays: number; dailyPrintHours: number };

/**
 * When the parcel leaves the maker. Counts the queue already on that printer, the print itself,
 * the maker's own handling days, their days off, public holidays and the daily cut-off.
 */
export function dispatchDay(now: Date, m: MakerHours, i: { queueHours: number; printHours: number } | { productionDays: number }): { day: Day; productionDays: number } {
  const { day, hour } = localClock(now, m.state);
  const missedToday = hour >= m.cutoffHour || !isWorkday(day, m.state, m.workdays);
  const start = missedToday ? addWorkdays(addDays(day, 1), 0, m.state, m.workdays) : day;
  const productionDays = "productionDays" in i ? i.productionDays : Math.max(1, Math.ceil((i.queueHours + i.printHours) / m.dailyPrintHours));
  // The first production day is `start` itself.
  return { day: addWorkdays(start, productionDays - 1 + m.handlingDays, m.state, m.workdays), productionDays };
}

/** When the last of several prints is ready. Prints on one printer wait for each other; different printers work side by side. */
export function readyDay(now: Date, m: MakerHours, work: { printerId: string; queueHours: number; printSeconds: number }[]): { day: Day; productionDays: number; queueHours: number } {
  return [...Map.groupBy(work, (w) => w.printerId).values()]
    .map((on) => ({ ...dispatchDay(now, m, { queueHours: on[0].queueHours, printHours: on.reduce((t, w) => t + w.printSeconds, 0) / 3600 }), queueHours: on[0].queueHours }))
    .reduce((a, b) => (b.day > a.day ? b : a));
}

/** Carrier days run Monday to Friday and skip the destination's public holidays. */
export function arrivalWindow(dispatch: Day, transit: { min: number; max: number }, destState: State): { from: Day; to: Day } {
  return { from: addWorkdays(dispatch, transit.min, destState), to: addWorkdays(dispatch, transit.max, destState) };
}
