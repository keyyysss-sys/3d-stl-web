import { z } from "zod";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { jsonOf } from "@/server/body";
import { endpoint } from "@/server/http";
import { limit } from "@/server/limits";
import { EVENTS, JOURNEYS, track } from "@/server/track";

const Body = z.object({ event: z.enum(EVENTS), journey: z.enum(JOURNEYS) });
/** The few funnel steps only a browser can see. Counts steps, never words or addresses. */
export const POST = (req: Request) => endpoint(req, async () => {
  const { event, journey } = Body.parse(await jsonOf(req, 1024));
  // Money steps are recorded by the server when they really happen.
  if (["paid", "checkout_start", "brief_sent", "proposal_accepted", "sell_submitted"].includes(event)) return { ok: false };
  await limit(`track:${await clientIp()}`, 5000, 3600);
  await track((await getViewer()).visitorId, event, journey);
});
