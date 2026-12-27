import { z } from "zod";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { startUpload } from "@/server/files/service";
import { endpoint } from "@/server/http";
import { limit } from "@/server/limits";
import { track } from "@/server/track";

const Body = z.object({ filename: z.string().min(1).max(255), bytes: z.number().int().positive(), purpose: z.enum(["model", "photo", "attachment", "portfolio", "delivery"]) });

export const POST = (req: Request) => endpoint(req, async () => {
  const body = Body.parse(await req.json());
  const v = await getViewer();
  const many = "You have uploaded a lot of files in the last hour. Please wait a little and try again.";
  await limit(`upload:${v.visitorId ?? v.userId}`, 80, 3600, many);
  await limit(`upload:${await clientIp()}`, 600, 3600, many);
  const started = await startUpload(v, body);
  if (body.purpose === "model") await track(v.visitorId, "upload_start", "upload");
  return started;
});
