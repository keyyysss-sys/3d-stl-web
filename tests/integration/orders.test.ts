import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { buryJob } from "@/server/jobs/handlers";
import { checkoutQuotes, PriceChanged } from "@/server/orders/checkout";
import { orderForMaker } from "@/server/orders/core";
import { confirmReceived } from "@/server/orders/customer";
import { closeReport } from "@/server/admin/service";
import { acceptOrder, declineOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { orderView } from "@/server/orders/view";
import { startPayoutSetup } from "@/server/payments/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { createQuote, getQuote } from "@/server/quotes/service";
import { signedEvent } from "./fake-stripe";
import { SIGNED_BY } from "./settings";
import { bought, contact, emails, history, home, openShop, order, part, priced } from "./shop";
import { drain, maker, pay, place, upload, user, visitor } from "./world";

const stripe = openShop();

describe("buying a print", () => {
  it("stops looking for makers when one says it should not be printed, until staff clear it", async () => {
    const [near, next] = [await maker("Coburg Prints", "coburg vic"), await maker("Hobart Prints", "hobart tas")];
    const { o } = await bought(stripe);
    await declineOrder(near.user.id, o.id, "This should not be printed");
    await drain();
    const asked = () => db.select().from(schema.assignments).where(eq(schema.assignments.status, "offered"));
    expect(await asked()).toHaveLength(0);
    const [report] = await db.select().from(schema.reports);
    expect(report).toMatchObject({ orderId: o.id, status: "open", reporterUserId: near.user.id });
    // The customer is not told which maker complained.
    expect((await db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, o.id))).map((e) => e.message).join()).toMatch(/closer look/);

    await closeReport({ id: (await user("Sue Support", "support")).id, role: "support" }, report.id, false);
    await drain();
    expect((await asked()).map((a) => a.makerId)).toEqual([next.id]);
  });

  it("prices two people with the same file from one slicer run", async () => {
    await maker("Coburg Prints", "coburg vic");
    const people = [visitor(), visitor()], ids: string[] = [];
    for (const v of people) ids.push(await createQuote(v, { fileId: (await upload(v, part, "same.stl")).id }, await place("brunswick vic")));
    await drain();
    expect(await Promise.all(people.map(async (v, i) => (await getQuote(v, ids[i])).status))).toEqual(["priced", "priced"]);
    const chosen = await Promise.all(people.map(async (v, i) => (await getQuote(v, ids[i])).sliceId));
    expect(chosen[0]).toBe(chosen[1]);
  });

  it("goes from file to a paid order that the nearest maker accepts, posts and gets paid for", async () => {
    const near = await maker("Coburg Prints", "coburg vic");
    await maker("Hobart Prints", "hobart tas");
    const { v, q, o } = await bought(stripe);

    // Price came from the slicer, not from us.
    const [slice] = await db.select().from(schema.slices).where(eq(schema.slices.id, q.sliceId!));
    expect(slice).toMatchObject({ status: "done", slicerVersion: "2.5.4" });
    expect(q.price).toMatchObject({ grams: slice.filamentGrams, printSeconds: slice.printSeconds, shippingCents: 990 });
    expect(q.printerId).toBe(near.printerId);

    expect(o).toMatchObject({ status: "finding_maker", totalCents: q.price!.totalCents });
    const accepted = await acceptOrder(near.user.id, o.id);
    expect(accepted).toMatchObject({ status: "accepted", makerId: near.id, dispatchBy: q.timing!.dispatchBy });
    await startPrinting(near.user.id, o.id);
    await markPosted(near.user.id, o.id, { carrier: "Australia Post", trackingNumber: "ABC123" });
    await confirmReceived(o.id, v);
    await drain();

    // Not set up for payouts yet, so the money waits and they are told.
    const transfer = async () => (await db.select().from(schema.transfers))[0];
    expect(await transfer()).toMatchObject({ status: "blocked", amountCents: q.price!.earningsCents, commissionCents: q.price!.platformFeeCents });
    expect(stripe.made(/^\/v1\/transfers$/)).toHaveLength(0);

    // They finish Stripe's form. The waiting transfer goes out once, tied to the customer's charge.
    await startPayoutSetup(near.user, "/maker/payouts");
    const [acct] = await db.select().from(schema.payoutAccounts);
    stripe.accounts.set(acct.providerAccountId, { transfers: "active", payouts: "active" });
    const ev = signedEvent("v2.core.account[configuration.recipient].capability_status_updated", { id: acct.providerAccountId, type: "v2.core.account" }, { v2: true, secret: SIGNED_BY.accounts });
    expect(await acceptStripeEvent(ev.payload, ev.signature)).toBe("stored");
    await drain();
    expect(await transfer()).toMatchObject({ status: "paid", providerTransferId: expect.stringMatching(/^tr_/) });
    const [call] = stripe.made(/^\/v1\/transfers$/);
    expect(call.body).toMatchObject({ amount: String(q.price!.earningsCents), currency: "aud", destination: acct.providerAccountId, transfer_group: o.checkoutId });
    expect(call.body.source_transaction).toMatch(/^ch_/);

    const steps = await history(o.id);
    expect(steps).toEqual(["finding_maker", "note", "accepted", "printing", "dispatched", "delivered", "completed"]);
    expect((await orderView(v, o.code)).events.map((e) => e.to ?? "note"), "the customer reads it newest first").toEqual(steps.toReversed());
    expect(await emails()).toEqual(["maker-new-order", "order-accepted", "order-dispatched", "order-paid", "order-printing", "payout-blocked", "payout-sent", "review-invite"].sort());
    // No Resend key here, so nothing may claim to have been sent.
    expect(new Set((await db.select({ s: schema.emails.status }).from(schema.emails)).map((e) => e.s))).toEqual(new Set(["held"]));
  });

  it("does not tell a maker that their job is gone when it is our database that has trouble", async () => {
    const m = await maker("Coburg Prints", "coburg vic"), { o } = await bought(stripe);
    const open = (id: string) => db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '50ms'`);
      return orderForMaker(tx, m.user.id, id).then(() => "found", (e: Error) => (e.cause instanceof Error ? e.cause.message : e.message));
    });
    expect(await open(crypto.randomUUID())).toBe("We could not find that job.");
    await db.transaction(async (other) => {
      await other.select().from(schema.orders).for("update"); // somebody else is at it, and does not let go
      expect(await open(o.id)).toBe("canceling statement due to lock timeout");
    });
  });

  it("sends Stripe exactly the total the customer agreed to", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { q, o } = await bought(stripe);
    const [s] = stripe.made(/checkout\/sessions$/);
    expect(Number(s.body["line_items[0][price_data][unit_amount]"])).toBe(q.price!.totalCents);
    expect(s.body).toMatchObject({ mode: "payment", client_reference_id: o.checkoutId, "line_items[0][price_data][currency]": "aud", "payment_intent_data[transfer_group]": o.checkoutId });
  });

  it("refuses to charge a total that has changed since the page was shown", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await db.update(schema.printers).set({ hourlyRateCents: 2000 }).where(eq(schema.printers.id, m.printerId));
    const e = await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents }).catch((x) => x);
    expect(e).toBeInstanceOf(PriceChanged);
    expect(e.totalCents).toBeGreaterThan(q.price!.totalCents);
    expect(await order()).toBeUndefined();
  });

  it("lets someone leave the payment page and try again without a second live order", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    const args = { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents };
    await checkoutQuotes(v, args);
    await checkoutQuotes(v, args);
    const rows = await db.select().from(schema.orders).orderBy(schema.orders.createdAt);
    expect(rows.map((r) => r.status)).toEqual(["cancelled", "awaiting_payment"]);
    expect([...stripe.sessions.values()].slice(-2).map((s) => s.status)).toEqual(["expired", "open"]);
  });

  it("does not let someone start again if they have in fact just paid", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    const args = { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents };
    await checkoutQuotes(v, args);
    [...stripe.sessions.values()].at(-1)!.status = "complete";
    await expect(checkoutQuotes(v, args)).rejects.toThrow(/just been paid/);
  });
});

describe("payment webhooks", () => {
  it("never marks an order paid without a valid signature", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const s = [...stripe.sessions.values()].at(-1)!;
    const forged = signedEvent("checkout.session.completed", { id: s.id, payment_status: "paid", payment_intent: "pi_x", amount_total: s.amount }, { secret: "whsec_wrong" });
    expect(await acceptStripeEvent(forged.payload, forged.signature)).toBe("rejected");
    expect(await acceptStripeEvent(forged.payload, null)).toBe("rejected");
    const real = signedEvent("checkout.session.completed", { id: s.id, payment_status: "unpaid", payment_intent: "pi_x", amount_total: s.amount });
    expect(await acceptStripeEvent(real.payload.replace("unpaid", "paid"), real.signature)).toBe("rejected");
    await drain();
    expect((await order()).status).toBe("awaiting_payment");
    // A genuine event that says the money has not arrived yet changes nothing either.
    expect(await acceptStripeEvent(real.payload, real.signature)).toBe("stored");
    await drain();
    expect((await order()).status).toBe("awaiting_payment");
  });

  it("treats a repeated event as one payment", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const o = await order();
    const first = await pay(stripe, o.checkoutId);
    expect(await acceptStripeEvent(first.ev.payload, first.ev.signature)).toBe("duplicate");
    await pay(stripe, o.checkoutId); // a different event about the same session
    await drain();
    expect(await db.select().from(schema.assignments)).toHaveLength(1);
    expect((await emails()).filter((k) => k === "order-paid")).toHaveLength(1);
  });

  it("does not accept a payment for the wrong amount", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    const o = await order();
    await pay(stripe, o.checkoutId, { amount: 100 });
    await drain({ expectFailures: true });
    expect((await order()).status).toBe("awaiting_payment");
    expect((await db.select().from(schema.webhookEvents))[0].error).toMatch(/expected/);
  });
});

describe("a model that has already been read", () => {
  it("is not read twice, and a failure later on does not mark it unreadable", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor();
    const q = await priced(v);
    const again = await createQuote(v, { fileId: q.modelFileId }, await place("brunswick vic"));
    expect(await db.select().from(schema.jobs).where(and(eq(schema.jobs.kind, "model.analyse"), eq(schema.jobs.status, "queued")))).toHaveLength(0);
    expect((await getQuote(v, again)).status).toBe("priced");
    await buryJob({ kind: "model.analyse", payload: { fileId: q.modelFileId } } as unknown as Parameters<typeof buryJob>[0], "Something after the analysis failed");
    const [a] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.modelFileId));
    expect(a.status).toBe("ready");
  });
});
