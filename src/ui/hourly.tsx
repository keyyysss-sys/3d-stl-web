import { money } from "@/lib/format";
import { perHour } from "@/lib/wage";

/** Turns a price into an hourly rate next to what a casual worker has to be paid, so nobody undercharges without knowing it. */
export function Hourly({ keepCents, hours, wage }: { keepCents: number; hours: string; /** Null when we do not know the current one. */ wage: number | null }) {
  const rate = perHour(keepCents, hours);
  if (rate === null) return null;
  return <>That is <b className="figures">{money(rate)} an hour</b> for you.{wage !== null && (rate < wage ? <> <b>Less than the {money(wage)}</b> a casual employee has to be paid, so think about charging more.</> : <> A casual employee has to be paid at least {money(wage)}.</>)}</>;
}
