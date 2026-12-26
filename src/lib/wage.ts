import { CASUAL_WAGE } from "@/config";

/** The casual minimum, or null once a newer one has replaced it and nobody has updated ours. */
export const casualWage = (now = new Date()): number | null => (now <= new Date(`${CASUAL_WAGE.until}T23:59:59+10:00`) ? CASUAL_WAGE.cents : null);

/** What somebody makes for each hour, or null until they have said how many. */
export function perHour(keepCents: number, hours: string): number | null {
  const h = Number.parseFloat(hours);
  return h > 0 && keepCents > 0 ? Math.floor(keepCents / h) : null;
}
