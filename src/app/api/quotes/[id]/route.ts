import { z } from "zod";
import { getViewer } from "@/server/auth/viewer";
import { endpoint } from "@/server/http";
import { getQuote, lineOf, refreshQuote } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";

/** The quote page asks here every second or so while the slicer is working. */
export const GET = (req: Request, { params }: RouteContext<"/api/quotes/[id]">) => endpoint(req, async () => {
  const id = z.uuid().parse((await params).id);
  const v = await getViewer(), q = await getQuote(v, id);
  if (["analysing", "slicing"].includes(q.status)) {
    // Until its turn comes nothing about it can change, and everybody in a long line asks. So this is all they get.
    const line = await lineOf(q);
    if (line) return { line };
    // It may be ready to move on even if the worker's nudge was missed.
    await refreshQuote(id, v.from);
  }
  return quoteView(v, id);
});
