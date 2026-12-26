import { recordEmailEvent, verifyResend } from "@/server/email/outbox";

export async function POST(req: Request) {
  const body = await req.text();
  if (!verifyResend(req.headers, body)) return Response.json({ received: false }, { status: 400 });
  await recordEmailEvent(JSON.parse(body));
  return Response.json({ received: true });
}
