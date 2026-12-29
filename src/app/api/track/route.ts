import { z } from "zod";
import { clientIp } from "@/server/auth/viewer";
import { jsonOf } from "@/server/body";
import { endpoint } from "@/server/http";
import { count, EVENTS, JOURNEYS } from "@/server/track";

/** Money steps are recorded by the server when they really happen. */
const SEEN = EVENTS.filter((e) => !["paid", "checkout_start", "brief_sent", "proposal_accepted", "sell_submitted"].includes(e));
const Body = z.object({ visit: z.uuid(), steps: z.array(z.object({ event: z.enum(SEEN), journey: z.enum(JOURNEYS) })).min(1).max(30) });
/** The few funnel steps only a browser can see. Counts steps, never words or addresses. */
export const POST = (req: Request) => endpoint(req, async () => {
  const { visit, steps } = Body.parse(await jsonOf(req, 4096));
  return { ok: count(await clientIp(), steps, visit) };
});
