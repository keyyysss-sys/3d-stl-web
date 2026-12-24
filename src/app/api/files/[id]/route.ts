import { z } from "zod";
import { disposition } from "@/lib/filename";
import { getViewer } from "@/server/auth/viewer";
import { readableFile } from "@/server/files/access";
import { storage } from "@/server/storage";

const PICTURES = ["image/jpeg", "image/png", "image/webp"];

/** Every private file goes through this door, and `readableFile` decides who may pass. */
export async function GET(_req: Request, { params }: RouteContext<"/api/files/[id]">) {
  const { id } = await params;
  const file = z.uuid().safeParse(id).success ? await readableFile(await getViewer(), id) : null;
  if (!file) return new Response("Not found", { status: 404 });
  const data = await storage().get(file.storageKey);
  return new Response(new Uint8Array(data), {
    headers: {
      "content-type": file.contentType,
      "content-length": String(data.length),
      // Only plain pictures open in the browser. Anything else, including SVG, is a download.
      "content-disposition": disposition(PICTURES.includes(file.contentType) ? "inline" : "attachment", file.filename),
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "cache-control": file.isPublic ? "public, max-age=31536000, immutable" : "private, max-age=3600",
    },
  });
}
