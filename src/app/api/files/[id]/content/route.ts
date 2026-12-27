import { env } from "@/server/env";
import { Refused } from "@/server/errors";
import { getFile } from "@/server/files/service";
import { endpoint } from "@/server/http";
import { storage, uploadAllowed } from "@/server/storage";

/** Receives uploads when files are kept on this server's own disk. With a bucket, browsers send straight to it instead. */
export const PUT = (req: Request, { params }: RouteContext<"/api/files/[id]/content">) => endpoint(req, async () => {
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  if (!storage().disk || !uploadAllowed(id, Number(q.get("expires")), q.get("sig") ?? "")) throw new Refused("This upload link has expired. Please add the file again.", 403);
  const file = await getFile(id);
  if (!file || file.status !== "pending" || !req.body) throw new Refused("This file has already been uploaded.", 409);
  const max = env().MAX_UPLOAD_MB * 1024 * 1024;
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new Refused("That file is too large.", 413);
  return { bytes: await storage().disk!.take(file.storageKey, req.body as unknown as AsyncIterable<Uint8Array>, max) };
});
