import { z } from "zod";
import { disposition } from "@/lib/filename";
import { getViewer } from "@/server/auth/viewer";
import { readableFile } from "@/server/files/access";
import { openToAll } from "@/server/files/listed";
import { getFile, linkTo, PICTURES } from "@/server/files/service";
import { storage } from "@/server/storage";

const nothing = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

/** Every file goes through this door. `openToAll` and `readableFile` decide who may pass. */
export async function GET(req: Request, { params }: RouteContext<"/api/files/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return nothing();
  const open = await openToAll(id), file = open ? await getFile(id) : await readableFile(await getViewer(), id);
  if (file?.status !== "stored") return nothing();
  // What is in a file never changes, so its id says it all. A private one may stay in the browser, but the browser has to ask here
  // every time it wants to show it. That way it stops working for somebody the moment they may no longer see it.
  const headers = { etag: `"${file.id}"`, "cache-control": open ? "public, max-age=3600" : "private, no-cache" };
  if (req.headers.get("if-none-match")?.includes(headers.etag)) return new Response(null, { status: 304, headers });
  const link = await linkTo(file);
  if (link) return new Response(null, { status: 302, headers: { location: link, "cache-control": "no-store" } });
  const { disk } = storage();
  return new Response(disk ? disk.give(file.storageKey) : new Uint8Array(await storage().get(file.storageKey)), {
    headers: {
      ...headers,
      "content-type": file.contentType,
      "content-length": String(file.bytes),
      "content-disposition": disposition(PICTURES.includes(file.contentType) ? "inline" : "attachment", file.filename),
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
