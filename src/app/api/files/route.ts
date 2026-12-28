import { z } from "zod";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { startUpload } from "@/server/files/service";
import { jsonOf } from "@/server/body";
import { endpoint } from "@/server/http";
import { Refused } from "@/server/errors";
import { limit, spend } from "@/server/limits";
import { track } from "@/server/track";

const Body = z.object({ filename: z.string().min(1).max(255), bytes: z.number().int().positive().max(1024 ** 3), purpose: z.enum(["model", "photo", "attachment", "portfolio", "delivery"]) });

export const POST = (req: Request) => endpoint(req, async () => {
  const body = Body.parse(await jsonOf(req));
  const v = await getViewer();
  const many = "You have uploaded a lot of files in the last hour. Please wait a little and try again.";
  await limit(`upload:${v.visitorId ?? v.userId}`, 80, 3600, many);
  const from = await clientIp(), megabytes = Math.ceil(body.bytes / (1024 * 1024));
  await limit(`upload:${from}`, 600, 3600, many);
  // A file nobody ever uses stays with us for weeks, so what counts is not only how many there are but also how big.
  if ((await spend(`upload-mb:${v.visitorId ?? v.userId}`, megabytes, 3600)) > 1500 || (await spend(`upload-mb:${from}`, megabytes, 3600)) > 10_000) throw new Refused(many, 429);
  const started = await startUpload(v, body);
  if (body.purpose === "model") await track(v.visitorId, "upload_start", "upload");
  return started;
});
