import { textOf } from "@/server/body";
import { recordEmailEvent, verifyResend } from "@/server/email/outbox";
import { endpointOutside } from "@/server/http";

/** Resend reports what became of each email here. */
export const POST = (req: Request) => endpointOutside(async () => {
  const body = await textOf(req, 2 * 1024 * 1024);
  if (!verifyResend(req.headers, body)) return false;
  await recordEmailEvent(JSON.parse(body));
  return true;
});
