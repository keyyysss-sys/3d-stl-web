"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ownPage } from "@/lib/own-page";
import { attempt, f, read, type State } from "@/server/action";
import { getViewer, requireUser } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { Refused } from "@/server/errors";
import { paymentMode } from "@/server/payments/driver";
import { recordPaid, syncPayoutAccount } from "@/server/payments/service";

/** These only exist on a test site. With real payments connected, every one of them refuses. */
function simulatedOnly() {
  if (paymentMode() !== "simulated") throw new Refused("Simulated payments are switched off.", 404);
}
/** The driver writes these as whole addresses, like it does for Stripe. */
const inside = (url: string) => ownPage(URL.canParse(url) ? new URL(url).pathname + new URL(url).search : url);

export async function pretendToPay(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    simulatedOnly();
    const i = read(form, { sessionId: f.text("session", 80), next: f.text("page", 500) });
    const v = await getViewer();
    const [row] = await db.select({ p: schema.payments, visitorId: schema.checkouts.visitorId, userId: schema.checkouts.userId }).from(schema.payments).innerJoin(schema.checkouts, eq(schema.checkouts.id, schema.payments.checkoutId)).where(and(eq(schema.payments.sessionId, i.sessionId), eq(schema.payments.provider, "simulated")));
    if (!row || !(row.visitorId === v.visitorId || (v.userId && row.userId === v.userId))) throw new Refused("We could not find that payment.", 404);
    if (row.p.status === "expired") throw new Refused("This payment page has closed. Go back and try again.", 409);
    await recordPaid({ sessionId: i.sessionId, paymentIntentId: `sim_pi_${row.p.id}`, chargeId: `sim_ch_${row.p.id}`, amountCents: row.p.amountCents, livemode: false });
    // Coming back from Stripe loads the whole page again. This does the same, so the bag in the header is empty.
    revalidatePath("/", "layout");
    redirect(inside(i.next));
  });
}

export async function pretendToOnboard(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    simulatedOnly();
    const i = read(form, { account: f.text("account", 80), next: f.text("page", 500) });
    const { userId } = await requireUser("/account");
    const PA = schema.payoutAccounts;
    const [a] = await db.update(PA).set({ transfersActive: true, payoutsActive: true, requirementsDue: [] }).where(and(eq(PA.providerAccountId, i.account), eq(PA.userId, userId), eq(PA.provider, "simulated"))).returning();
    if (!a) throw new Refused("We could not find that account.", 404);
    await syncPayoutAccount(i.account);
    redirect(inside(i.next));
  });
}
