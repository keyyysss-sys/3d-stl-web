import { Refused } from "@/server/errors";
import { getFile } from "@/server/files/service";
import { endpoint } from "@/server/http";
import { storage, uploadAllowed } from "@/server/storage";

/** How many copies of a file are on their way in right now. */
const arriving = new Map<string, number>();

/** Receives uploads when files are kept on this server's own disk. With a bucket, browsers send straight to it instead. */
export const PUT = (req: Request, { params }: RouteContext<"/api/files/[id]/content">) => endpoint(req, async () => {
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  if (!storage().disk || !uploadAllowed(id, Number(q.get("expires")), q.get("sig") ?? "")) throw new Refused("This upload link has expired. Please add the file again.", 403);
  const file = await getFile(id);
  if (!file || file.status !== "pending" || !req.body) throw new Refused("This file has already been uploaded.", 409);
  // Exactly as much as they said it would be. That was checked, and counted, when they asked for the address.
  if (Number(req.headers.get("content-length") ?? 0) > file.bytes) throw new Refused("That file is larger than you said it would be. Please add it again.", 413);
  // Somebody whose connection dropped may start again while the first try is still being given up. More than that is not a person.
  if ((arriving.get(id) ?? 0) > 1) throw new Refused("This file is already being uploaded.", 409);
  arriving.set(id, (arriving.get(id) ?? 0) + 1);
  try {
    return { bytes: await storage().disk!.take(file.storageKey, req.body as unknown as AsyncIterable<Uint8Array>, file.bytes) };
  } finally {
    const left = arriving.get(id)! - 1;
    if (left) arriving.set(id, left);
    else arriving.delete(id);
  }
});
