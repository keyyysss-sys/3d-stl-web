import { z } from "zod";
import { getViewer } from "@/server/auth/viewer";
import { completeUpload } from "@/server/files/service";
import { endpoint } from "@/server/http";
import { track } from "@/server/track";

export const POST = (req: Request, { params }: RouteContext<"/api/files/[id]/complete">) => endpoint(req, async () => {
  const v = await getViewer();
  const f = await completeUpload(v, z.uuid().parse((await params).id));
  if (f.purpose === "model") await track(v.visitorId, "upload_done", "upload");
  return { id: f.id, filename: f.filename, bytes: f.bytes };
});
