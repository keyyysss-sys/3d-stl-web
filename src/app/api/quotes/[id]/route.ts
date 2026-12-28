import { z } from "zod";
import { getViewer } from "@/server/auth/viewer";
import { endpoint } from "@/server/http";
import { quoteView } from "@/server/quotes/view";
import { refreshQuote } from "@/server/quotes/service";

/** The quote page asks here every second or so while the slicer is working. */
export const GET = (req: Request, { params }: RouteContext<"/api/quotes/[id]">) => endpoint(req, async () => {
  const id = z.uuid().parse((await params).id);
  const v = await getViewer();
  const view = await quoteView(v, id);
  // A quote that is waiting may be ready to move on even if the worker's nudge was missed.
  if (["analysing", "slicing"].includes(view.status)) {
    await refreshQuote(id, v.from);
    return quoteView(v, id);
  }
  return view;
});
