import { acceptStripeEvent } from "@/server/payments/webhooks";

/** Stripe reports payments, refunds, disputes and payouts here. The signature is checked before anything is read. */
export async function POST(req: Request) {
  const result = await acceptStripeEvent(await req.text(), req.headers.get("stripe-signature"));
  return Response.json({ received: result !== "rejected" }, { status: result === "rejected" ? 400 : 200 });
}
