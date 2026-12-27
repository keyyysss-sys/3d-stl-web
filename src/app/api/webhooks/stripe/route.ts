import { textOf } from "@/server/body";
import { endpointOutside } from "@/server/http";
import { acceptStripeEvent } from "@/server/payments/webhooks";

/** Stripe reports payments, refunds, disputes and payouts here. The signature is checked before anything is read. */
export const POST = (req: Request) => endpointOutside(async () => (await acceptStripeEvent(await textOf(req, 2 * 1024 * 1024), req.headers.get("stripe-signature"))) !== "rejected");
