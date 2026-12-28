import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as desk from "@/server/admin/desk";
import { workload } from "@/server/admin/queries";
import * as admin from "@/server/admin/service";
import { news } from "@/server/account";
import { db, schema } from "@/server/db";
import { startPayoutSetup } from "@/server/payments/service";
import { acceptStripeEvent } from "@/server/payments/webhooks";
import { checkWaitlist } from "@/server/orders/assign";
import { cancelOrder, confirmReceived, decideRefund, reportProblem } from "@/server/orders/customer";
import { acceptOrder, declineOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { disputeEvent } from "./fake-stripe";
import { bought, emails, history, monthLater, openShop, order } from "./shop";
import { drain, maker, user } from "./world";

const stripe = openShop();
const HURRY = { hurry: ["order.auto-complete" as const] };
const boss = async () => ({ id: (await user("Ada Admin", "admin")).id, role: "admin" as const });
const support = async () => ({ id: (await user("Sue Support", "support")).id, role: "support" as const });
const transfer = async () => (await db.select().from(schema.transfers))[0];

/** A maker whose payouts are set up, with an order they have already posted. */
async function posted() {
  const a = await maker("Coburg Prints", "coburg vic");
  await startPayoutSetup(a.user, "/maker/payouts");
  const [acct] = await db.select().from(schema.payoutAccounts);
  await db.update(schema.payoutAccounts).set({ transfersActive: true });
  stripe.accounts.set(acct.providerAccountId, { transfers: "active", payouts: "active" });
  const { v, o } = await bought(stripe);
  await acceptOrder(a.user.id, o.id);
  await startPrinting(a.user.id, o.id);
  await markPosted(a.user.id, o.id, { carrier: "Australia Post", trackingNumber: "X1" });
  return { a, v, o, acct };
}
const refund = async () => (await db.select().from(schema.refunds).orderBy(schema.refunds.createdAt)).at(-1)!;

describe("settling a problem", () => {
  it("pays the maker after a request is turned down, even if the customer never comes back", async () => {
    const { v, o } = await posted();
    await reportProblem(o.id, v, { problem: "It has not arrived", detail: "" });
    await monthLater(o.id);
    await drain(HURRY);
    expect((await order()).status).toBe("dispatched"); // the timer went off while the problem was open

    await decideRefund((await boss()).id, (await refund()).id, { approve: false, amountCents: 0, note: "Tracking shows it was signed for." });
    await drain(HURRY);
    expect((await order()).status).toBe("completed");
    expect((await transfer()).status).toBe("paid");
  });

  it("pays a maker whose finished order was held by a late complaint that was turned down", async () => {
    const { v, o } = await posted();
    await confirmReceived(o.id, v);
    await reportProblem(o.id, v, { problem: "Something else", detail: "Changed my mind" });
    await drain();
    expect((await transfer()).status).toBe("blocked");
    await decideRefund((await boss()).id, (await refund()).id, { approve: false, amountCents: 0, note: "Nothing is wrong with it." });
    await drain();
    expect((await transfer()).status).toBe("paid");
  });

  it("never decides a refund without a record of who did", async () => {
    const { v, o } = await posted(), staff = await boss();
    await reportProblem(o.id, v, { problem: "It arrived broken", detail: "" });
    const id = (await refund()).id, answer = () => admin.answerRefund(staff, id, { approve: true, amountCents: o.totalCents, note: "Sorry about that." });
    await db.execute(sql`alter table audit_log add constraint no_room check (action <> 'refund.approved') not valid`);
    try {
      await expect(answer()).rejects.toThrow();
      expect((await refund()).status).toBe("requested");
    } finally { await db.execute(sql`alter table audit_log drop constraint no_room`); }
    await answer();
    expect((await refund()).status).toBe("approved");
    expect((await db.select().from(schema.auditLog)).map((r) => [r.action, r.actorUserId])).toContainEqual(["refund.approved", staff.id]);
  });

  it("never approves more than is left, and tells the maker what a refund does to their pay", async () => {
    const { a, v, o } = await posted();
    const staff = await boss();
    await admin.refundOrder(staff, o.id, 500, "Postage back for the late parcel");
    await drain();
    expect((await news(a.user.id))[0]).toMatchObject({ title: `Part of ${o.title} was refunded` });
    await reportProblem(o.id, v, { problem: "It arrived broken", detail: "" });
    const id = (await refund()).id;
    await expect(decideRefund(staff.id, id, { approve: true, amountCents: o.totalCents, note: "" })).rejects.toThrow(/up to/);
    await decideRefund(staff.id, id, { approve: true, amountCents: o.totalCents - 500, note: "" });
    await drain();
    expect((await order()).status).toBe("refunded");
    expect((await news(a.user.id))[0]).toMatchObject({ title: `${o.title} was refunded` });
    expect(stripe.made(/^\/v1\/refunds$/).reduce((n, c) => n + Number(c.body.amount), 0)).toBe(o.totalCents);
  });
});

describe("staff on an order", () => {
  it("stops the maker when an order is refunded in full while they are printing", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await startPrinting(a.user.id, o.id);
    await expect(admin.refundOrder(await support(), o.id, o.totalCents, "Unsafe part")).rejects.toThrow(/administrator/);
    await admin.refundOrder(await boss(), o.id, o.totalCents, "The file is not safe to print");
    expect((await order()).status).toBe("cancelled");
    expect((await db.select().from(schema.assignments))[0].status).toBe("withdrawn");
    await drain();
    expect((await order()).status).toBe("refunded");
    expect((await emails()).filter((k) => k === "maker-order-withdrawn")).toHaveLength(1);
    expect(await emails()).not.toContain("provider-refunded"); // told once, when the job was taken away
  });

  it("moves a job off a maker who has gone quiet, to someone else", async () => {
    const a = await maker("Coburg Prints", "coburg vic"), b = await maker("Geelong Prints", "geelong vic");
    const { o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await admin.lookAgain(await support(), o.id);
    await drain();
    const rows = await db.select().from(schema.assignments).orderBy(schema.assignments.createdAt);
    expect(rows.map((r) => [r.makerId, r.status])).toEqual([[a.id, "withdrawn"], [b.id, "offered"]]);
    expect((await news(a.user.id))[0].title).toMatch(/moved to another maker/);
    await acceptOrder(b.user.id, o.id);
    expect(await order()).toMatchObject({ status: "accepted", makerId: b.id });
  });

  it("leaves the same makers alone after a full round, until staff say so", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    // Six offers nobody answered, all more than a day ago.
    for (let i = 0; i < 6; i++) {
      if (i) await db.insert(schema.assignments).values({ orderId: o.id, makerId: a.id, printerId: a.printerId, attempt: i + 1, earningsCents: 1, respondBy: new Date(), respondedAt: new Date(), status: "expired" });
      else await db.update(schema.assignments).set({ status: "expired", respondedAt: new Date() });
    }
    await db.execute(sql`update assignments set created_at = created_at - interval '3 days'`);
    await db.update(schema.orders).set({ status: "waitlisted" });
    const before = (await emails()).length;
    await checkWaitlist();
    await drain();
    expect((await emails()).length).toBe(before);
    expect((await db.select().from(schema.assignments)).every((r) => r.status === "expired")).toBe(true);

    await admin.lookAgain(await support(), o.id);
    await drain();
    expect((await db.select().from(schema.assignments)).filter((r) => r.status === "offered")).toHaveLength(1);
  });

  it("keeps a reported file on hold until someone decides, then either prints it or refunds it", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    await maker("Geelong Prints", "geelong vic");
    const { o } = await bought(stripe);
    await declineOrder(a.user.id, o.id, "This should not be printed");
    await drain();
    expect((await db.select().from(schema.assignments))).toHaveLength(1);
    await expect(admin.lookAgain(await support(), o.id)).rejects.toThrow(/Decide that first/);
    const [r] = await db.select().from(schema.reports);
    await admin.closeReport(await support(), r.id, false);
    await drain();
    expect((await db.select().from(schema.assignments)).map((x) => x.status).sort()).toEqual(["declined", "offered"]);

    await db.insert(schema.reports).values({ orderId: o.id, reason: "Looks like a weapon part" });
    await admin.refundOrder(await boss(), o.id, o.totalCents, "We do not print weapon parts");
    await drain();
    expect((await order()).status).toBe("refunded");
    expect((await db.select().from(schema.reports)).map((x) => x.status).sort()).toEqual(["actioned", "dismissed"]);
  });

  it("finishes an order for a customer who has gone quiet, but not over an open problem", async () => {
    const { v, o } = await posted();
    const staff = await boss();
    await expect(admin.finishForThem(await support(), o.id, "Tracking says delivered")).rejects.toThrow(/administrator/);
    await reportProblem(o.id, v, { problem: "Something else", detail: "" });
    await expect(admin.finishForThem(staff, o.id, "Tracking says delivered")).rejects.toThrow(/Settle that first/);
    await decideRefund(staff.id, (await refund()).id, { approve: false, amountCents: 0, note: "" });
    await admin.finishForThem(staff, o.id, "Tracking says delivered");
    await drain();
    expect((await transfer()).status).toBe("paid");
    expect((await history(o.id)).at(-1)).toBe("completed");
  });
});

describe("a lost dispute", () => {
  const lose = async (o: { checkoutId: string; totalCents: number }) => {
    const p = (await db.select().from(schema.payments).where(eq(schema.payments.checkoutId, o.checkoutId))).find((x) => x.status === "succeeded")!;
    for (const [type, status] of [["created", "needs_response"], ["closed", "lost"]] as const) {
      const ev = disputeEvent(stripe, type, status, o, p.paymentIntentId!);
      await acceptStripeEvent(ev.payload, ev.signature);
    }
    await monthLater((await order()).id);
    await drain(HURRY);
    return (await db.select().from(schema.disputes))[0];
  };

  it("holds the maker's pay until staff decide, and can keep it back", async () => {
    const { a, o } = await posted();
    const d = await lose(o), staff = await boss();
    expect((await order()).status).toBe("dispatched");
    await expect(admin.decideDispute(await support(), d.id, false, "Never posted")).rejects.toThrow(/administrator/);
    await admin.decideDispute(staff, d.id, false, "Never posted");
    await expect(admin.decideDispute(staff, d.id, true, "Second thoughts")).rejects.toThrow(/already/);
    await drain(HURRY);
    expect((await order()).status).toBe("refunded");
    expect(await transfer()).toBeUndefined();
    expect((await news(a.user.id))[0].body).toMatch(/will not be paid/);
  });

  it("can still pay a maker who did nothing wrong", async () => {
    const { o } = await posted();
    const d = await lose(o);
    await admin.decideDispute(await boss(), d.id, true, "Posted on time with tracking");
    await drain(HURRY);
    expect((await order()).status).toBe("completed");
    expect((await transfer()).status).toBe("paid");
  });
});

describe("cancelling", () => {
  it("tells the maker once", async () => {
    const a = await maker("Coburg Prints", "coburg vic");
    const { v, o } = await bought(stripe);
    await acceptOrder(a.user.id, o.id);
    await cancelOrder(o.id, v);
    await drain();
    expect((await news(a.user.id)).filter((n) => /cancelled|refunded/.test(n.title))).toHaveLength(1);
  });
});

describe("staff lists", () => {
  const names = <T extends object>(views: T) => Object.keys(views) as (keyof T)[];

  it("open in every view, when searched, and past the last page", async () => {
    await posted();
    for (const q of [null, "bracket", "50%_'"]) for (const page of [1, 2]) {
      for (const view of names(desk.ORDER_VIEWS)) await desk.findOrders({ view, q, page });
      for (const view of names(desk.DESIGN_VIEWS)) for (const source of [null, "originals"]) await desk.findDesigns({ view, q, source, page });
      for (const view of names(desk.PEOPLE_VIEWS)) await desk.findPeople({ view, q, page });
      for (const view of names(desk.MAIL_VIEWS)) await desk.findEmails({ view, q, page });
      await desk.reportsDesk({ q, page });
      await desk.staffLog(page);
    }
    expect((await desk.findOrders({ view: "open", q: null, page: 1 })).rows).toHaveLength(1);
    expect((await desk.findOrders({ view: "open", q: null, page: 2 })).rows).toHaveLength(0);
    expect((await desk.findOrders({ view: "done", q: "BRACKET", page: 1 })).rows, "a search looks at every order, whatever the view").toHaveLength(1);
  });

  it("point out an order paid for months ago, until it is finished", async () => {
    const { v, o } = await posted();
    const old = async () => [(await desk.findOrders({ view: "old", q: null, page: 1 })).rows.length, (await workload()).find((w) => w.kind === "old")!.n];
    expect(await old()).toEqual([0, 0]);
    await db.update(schema.orders).set({ placedAt: sql`now() - interval '76 days'` }).where(eq(schema.orders.id, o.id));
    expect(await old()).toEqual([1, 1]);
    await confirmReceived(o.id, v);
    expect(await old()).toEqual([0, 0]);
  });
});
