import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { money } from "../../lib/format";
import { POLICY } from "../../config";
import { db, schema, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { describeError } from "../../lib/describe-error";
import { env } from "../env";
import { Refused } from "../errors";
import { enqueue } from "../jobs/queue";
import { formatFromName } from "../mesh/types";
import { hasOpenProblem, lockOrder, logEvent, move, O, orderLink, site, userEmail, type Order } from "../orders/core";
import { resume, speakUpBy } from "../orders/finish";
import { askAround, titles } from "../orders/parcel";
import { journeyOf, track } from "../track";
import { payments } from "./driver";
import { split } from "./split";

const { payments: P, transfers: T, refunds: R, payoutAccounts: PA } = schema;

/**
 * The only code that marks anything as paid. Called with facts from a verified webhook (or the
 * labelled simulator) and safe to call twice.
 */
export async function recordPaid(i: { sessionId: string; paymentIntentId: string; chargeId: string | null; amountCents: number; livemode: boolean }): Promise<"paid" | "already" | "late"> {
  // Counted after the money is safely recorded, so a lost statistic can never undo a payment.
  let step: (() => Promise<void>) | null = null;
  const outcome = await db.transaction(async (tx) => {
    const [pay] = await tx.select().from(P).where(eq(P.sessionId, i.sessionId)).for("update");
    if (!pay) throw new Error(`No payment for session ${i.sessionId}`);
    if (["succeeded", "partially_refunded", "refunded"].includes(pay.status)) return "already" as const;
    if (pay.amountCents !== i.amountCents) throw new Error(`Session ${i.sessionId} paid ${i.amountCents}, expected ${pay.amountCents}`);
    await tx.update(P).set({ status: "succeeded", paymentIntentId: i.paymentIntentId, chargeId: i.chargeId, livemode: i.livemode, paidAt: new Date() }).where(eq(P.id, pay.id));
    const [c] = await tx.select().from(schema.checkouts).where(eq(schema.checkouts.id, pay.checkoutId)).for("update");
    const orders = await tx.select().from(O).where(eq(O.checkoutId, c.id));
    if (c.status !== "open") {
      // Money arrived for a checkout we had closed. Send it straight back rather than keep it.
      for (const o of orders) await requestRefundRow(tx, o, pay.id, { amountCents: o.totalCents, reason: "Paid after the checkout had closed", by: "system", approved: true });
      return "late" as const;
    }
    await tx.update(schema.checkouts).set({ status: "paid" }).where(eq(schema.checkouts.id, c.id));
    for (const o of orders) {
      if (o.kind === "print") {
        await tx.update(schema.quotes).set({ status: "ordered" }).where(eq(schema.quotes.id, o.quoteId!));
        await move(tx, o, "finding_maker", { actor: "system", message: "Payment received." }, { placedAt: new Date() });
        await askAround(tx, o);
      } else {
        await move(tx, o, "in_progress", { actor: "system", message: "Payment received. Your designer can start." }, { placedAt: new Date() });
        await openProject(tx, o.projectId!);
        const [d] = await tx.select().from(schema.designers).where(eq(schema.designers.id, o.designerId!));
        const who = await userEmail(tx, d.userId);
        await notify(tx, d.userId, { title: `You are hired: ${o.title}`, body: "The customer has paid. You can start.", href: `/designer/projects/${o.code}` });
        await sendEmail(tx, { kind: "quote-accepted", to: who.email, orderId: o.id, dedupeKey: `quote-accepted:${o.id}`, subject: `You are hired: ${o.title}`, body: [`${o.customerName.split(" ")[0]} accepted your quote and has paid. You can start work.`, [["You earn", money(o.totalCents - o.platformFeeCents)]], "You are paid after the customer approves your files."], action: { label: "Open the project", url: site(`/designer/projects/${o.code}`) } });
      }
    }
    // Prints in one parcel are one job for one maker, and one link opens them all.
    const first = orders[0], jobs = [...Map.groupBy(orders, (o) => o.parcelId ?? o.id).values()], prints = jobs.filter(([o]) => o.kind === "print").length;
    const [q] = first.quoteId ? await tx.select({ designId: schema.quotes.designId, projectId: schema.quotes.projectId }).from(schema.quotes).where(eq(schema.quotes.id, first.quoteId)) : [];
    step = () => track(c.visitorId, "paid", q ? journeyOf(q) : "brief", first.quoteId);
    await sendEmail(tx, {
      kind: "order-paid", to: c.email, orderId: first.id, dedupeKey: `order-paid:${c.id}`, subject: `We have your order${orders.length > 1 ? "s" : ""}`,
      body: [
        `Thanks, ${c.name.split(" ")[0]}. ${prints > 1 ? "We have asked the makers to accept your prints, and will email you as each one does." : prints ? "We have asked the maker to accept the job and will email you as soon as they do." : "Your designer has been told and can start."}`,
        [...orders.map((o) => [`${o.title} (${o.code})`, money(o.totalCents)] as [string, string]), ["Total paid", money(c.totalCents)]],
        ...jobs.slice(1).map((job) => `${titles(job)}: ${orderLink(job[0])}`),
        ...(pay.provider === "simulated" ? ["This is a simulated payment on a test site. No money was taken."] : []),
      ],
      action: { label: jobs.length > 1 ? `See ${titles(jobs[0])}` : "See your order", url: orderLink(first) },
    });
    return "paid" as const;
  });
  await (step as (() => Promise<void>) | null)?.();
  return outcome;
}

/** Closes the brief to everyone who was not hired, and starts the clock on delivery. */
async function openProject(tx: Conn, projectId: string): Promise<void> {
  const { projects: Proj, proposals: Prop, designRequests: Req } = schema;
  const [row] = await tx.select({ proj: Proj, prop: Prop }).from(Proj).innerJoin(Prop, eq(Prop.id, Proj.proposalId)).where(eq(Proj.id, projectId));
  await tx.update(Proj).set({ stage: "in_progress", dueOn: new Date(Date.now() + row.prop.deliveryDays * 86_400_000).toISOString().slice(0, 10) }).where(eq(Proj.id, projectId));
  await tx.update(Req).set({ status: "hired" }).where(eq(Req.id, row.proj.requestId));
  await tx.update(Prop).set({ status: "declined" }).where(and(eq(Prop.requestId, row.proj.requestId), eq(Prop.status, "submitted")));
}

/* ------------------------------------------------------------------ refunds */

async function requestRefundRow(tx: Conn, o: Order, paymentId: string, i: { amountCents: number; reason: string; by: "customer" | "staff" | "system"; approved: boolean; decidedBy?: string }): Promise<string> {
  const [r] = await tx.insert(R).values({ orderId: o.id, paymentId, amountCents: i.amountCents, reason: i.reason, requestedBy: i.by, status: i.approved ? "approved" : "requested", decidedBy: i.decidedBy }).onConflictDoNothing().returning({ id: R.id });
  if (!r) throw new Refused("There is already a refund in progress for this order.", 409);
  if (i.approved) await enqueue(tx, "payment.refund", { refundId: r.id }, { dedupeKey: `refund:${r.id}`, maxAttempts: 8 });
  return r.id;
}

export async function paidPayment(tx: Conn, o: Order) {
  const [p] = await tx.select().from(P).where(and(eq(P.checkoutId, o.checkoutId), inArray(P.status, ["succeeded", "partially_refunded", "refunded"])));
  if (!p) throw new Refused("This order has not been paid, so there is nothing to refund.", 409);
  return p;
}

export async function refundedSoFar(tx: Conn, orderId: string): Promise<number> {
  const [r] = await tx.select({ n: sql<number>`coalesce(sum(${R.amountCents}), 0)` }).from(R).where(and(eq(R.orderId, orderId), eq(R.status, "succeeded")));
  return Number(r.n);
}

/** Opens a refund. `approved` ones go to the payment company straight away; the rest wait for staff. */
export async function openRefund(tx: Conn, o: Order, i: { amountCents: number; reason: string; by: "customer" | "staff" | "system"; approved: boolean; decidedBy?: string }): Promise<string> {
  const left = o.totalCents - (await refundedSoFar(tx, o.id));
  if (i.amountCents < 1 || i.amountCents > left) throw new Refused(left > 0 ? `You can refund up to ${money(left)} on this order.` : "This order has already been refunded in full.", 409);
  return requestRefundRow(tx, o, (await paidPayment(tx, o)).id, i);
}

/** Job: ask the payment company to send the money back. */
export async function runRefund(refundId: string): Promise<void> {
  const [r] = await db.select().from(R).where(eq(R.id, refundId));
  if (!r || !["approved", "processing"].includes(r.status) || r.providerRefundId) return;
  const [p] = await db.select().from(P).where(eq(P.id, r.paymentId));
  const driver = payments();
  if (!driver || driver.name !== p.provider) throw new Error(`The ${p.provider} driver is not active, so refund ${refundId} cannot run`);
  const result = await driver.refund({ paymentIntentId: p.paymentIntentId!, amountCents: r.amountCents, key: `refund:${r.id}` });
  await db.update(R).set({ providerRefundId: result.id, status: "processing" }).where(eq(R.id, r.id));
  if (result.status !== "processing") await settleRefund(result.id, result.status);
}

/** Records the final answer, from the API or a later webhook. Runs once per refund. */
export async function settleRefund(providerRefundId: string, status: "succeeded" | "failed", error?: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(R).where(eq(R.providerRefundId, providerRefundId)).for("update");
    if (!r || r.status === "succeeded" || (r.status === "failed" && status === "failed")) return;
    await tx.update(R).set({ status, error: error ?? null }).where(eq(R.id, r.id));
    let o = await lockOrder(tx, r.orderId);
    if (status === "failed") {
      await logEvent(tx, o.id, { actor: "system", message: "The refund could not be sent. Our team has been told and will sort it out." });
      return;
    }
    const [p] = await tx.update(P).set({ refundedCents: sql`${P.refundedCents} + ${r.amountCents}`, status: sql`case when ${P.refundedCents} + ${r.amountCents} >= ${P.amountCents} then 'refunded' else 'partially_refunded' end::payment_status` }).where(eq(P.id, r.paymentId)).returning();
    const total = await refundedSoFar(tx, o.id);
    const full = total >= o.totalCents;
    if (full) o = await move(tx, o, "refunded", { actor: "system", message: `${money(r.amountCents)} refunded to your card.` });
    else {
      await logEvent(tx, o.id, { actor: "system", message: `${money(r.amountCents)} refunded to your card.` });
      await resume(tx, o);
    }
    if (full && o.kind === "design") await tx.update(schema.projects).set({ stage: "cancelled" }).where(and(eq(schema.projects.id, o.projectId!), inArray(schema.projects.stage, ["in_progress", "delivered", "changes_requested"])));
    await clawBack(tx, o, r.id);
    await tellProvider(tx, o, full, `refund:${r.id}`);
    await notify(tx, o.userId, { title: `${money(r.amountCents)} refunded for ${o.title}`, href: `/orders/${o.code}` });
    await sendEmail(tx, {
      kind: "refund-paid", to: o.email, orderId: o.id, dedupeKey: `refund-paid:${r.id}`, subject: `We have refunded ${money(r.amountCents)}`,
      body: [`Your refund for ${o.title} has been sent to the card you paid with. Banks usually take 5 to 10 business days to show it.`, ...(p.provider === "simulated" ? ["This is a simulated refund on a test site. No money moved."] : [])],
      action: { label: "See your order", url: orderLink(o) },
    });
  });
}

/** After a refund or a lost dispute, brings what the provider is owed, or was already sent, down to their share of what is left. */
export async function clawBack(tx: Conn, o: Order, cause: string): Promise<void> {
  const [t] = await tx.select().from(T).where(eq(T.orderId, o.id)).for("update");
  if (!t || t.status === "reversed") return;
  const { providerCents, commissionCents } = split(o, await refundedSoFar(tx, o.id)), back = t.amountCents - providerCents;
  if (t.status === "paid" && back > 0) await payments()?.reverseTransfer({ transferId: t.providerTransferId!, amountCents: back, key: `reverse:${cause}` });
  await tx.update(T).set({ amountCents: providerCents, commissionCents, ...(!providerCents && { status: "reversed" as const }) }).where(eq(T.id, t.id));
}

/** Whoever did the work hears what a refund or a lost dispute means for their pay. Someone who already lost the job was told then. */
export async function tellProvider(tx: Conn, o: Order, full: boolean, key: string): Promise<void> {
  const { makers: M, designers: De, assignments: A } = schema;
  const [who] = o.kind === "design"
    ? await tx.select({ userId: De.userId }).from(De).where(eq(De.id, o.designerId!))
    : await tx.select({ userId: M.userId }).from(A).innerJoin(M, eq(M.id, A.makerId)).where(and(eq(A.orderId, o.id), inArray(A.status, ["accepted", "fulfilled"])));
  if (!who) return;
  const body = full ? "The customer got all their money back, so you will not be paid for this one." : `The customer got part of their money back. Your share is now ${money(split(o, await refundedSoFar(tx, o.id)).providerCents)}.`;
  const title = full ? `${o.title} was refunded` : `Part of ${o.title} was refunded`, href = o.kind === "print" ? `/maker/jobs/${o.code}` : `/designer/projects/${o.code}`;
  await notify(tx, who.userId, { title, body, href });
  await sendEmail(tx, { kind: "provider-refunded", to: (await userEmail(tx, who.userId)).email, orderId: o.id, dedupeKey: `provider-refunded:${key}`, subject: title, body: [body, ...(env().SUPPORT_EMAIL ? ["If you think this is wrong, reply to this email."] : [])], action: { label: "See the job", url: site(href) } });
}

/* ---------------------------------------------------------------- transfers */

/** The order is finished, so the maker or designer is owed their share. */
export async function oweProvider(tx: Conn, o: Order): Promise<void> {
  const [who] = o.kind === "print"
    ? await tx.select({ userId: schema.makers.userId }).from(schema.makers).where(eq(schema.makers.id, o.makerId!))
    : await tx.select({ userId: schema.designers.userId }).from(schema.designers).where(eq(schema.designers.id, o.designerId!));
  const p = await paidPayment(tx, o);
  const { providerCents, commissionCents } = split(o, await refundedSoFar(tx, o.id));
  await tx.insert(T).values({ orderId: o.id, payeeUserId: who.userId, amountCents: providerCents, commissionCents, provider: p.provider }).onConflictDoNothing();
  await enqueue(tx, "payment.transfer", { orderId: o.id }, { dedupeKey: `transfer:${o.id}`, maxAttempts: 8 });
}

/** Job: send a provider their money, once, and only when nothing is in dispute. */
export async function runTransfer(orderId: string): Promise<void> {
  const [t] = await db.select().from(T).where(eq(T.orderId, orderId));
  if (!t || !["pending", "blocked", "failed"].includes(t.status) || t.providerTransferId || t.amountCents === 0) return;
  const [o] = await db.select().from(O).where(eq(O.id, orderId));
  const [acct] = await db.select().from(PA).where(eq(PA.userId, t.payeeUserId));
  const p = await paidPayment(db, o);
  const block = async (blockedReason: string, tell: boolean) => {
    await db.transaction(async (tx) => {
      await tx.update(T).set({ status: "blocked", blockedReason }).where(eq(T.id, t.id));
      if (!tell) return;
      const who = await userEmail(tx, t.payeeUserId);
      const page = o.kind === "print" ? "/maker/payouts" : "/designer/payouts";
      await notify(tx, t.payeeUserId, { title: `Set up payouts to receive ${money(t.amountCents)}`, href: page });
      await sendEmail(tx, { kind: "payout-blocked", to: who.email, orderId, dedupeKey: `payout-blocked:${t.id}`, subject: `Set up payouts to receive ${money(t.amountCents)}`, body: [`You finished ${o.title}, and ${money(t.amountCents)} is ready for you. We need your payout details before we can send it.`], action: { label: "Set up payouts", url: site(page) } });
    });
  };
  if (await hasOpenProblem(db, orderId)) return block("There is an open refund or dispute on this order.", false);
  if (!acct?.transfersActive || acct.provider !== p.provider) return block("Payout details are not finished.", true);
  const driver = payments();
  if (!driver || driver.name !== p.provider || !p.chargeId) throw new Error(`Cannot transfer for order ${orderId}: driver or charge missing`);
  const sent = await driver.transfer({ accountId: acct.providerAccountId, amountCents: t.amountCents, chargeId: p.chargeId, group: o.checkoutId, key: `transfer:${t.id}` });
  await db.transaction(async (tx) => {
    const [now] = await tx.select().from(T).where(eq(T.id, t.id)).for("update");
    if (now.providerTransferId) return;
    // A refund can settle while the money is on its way. Take the difference back, so their balance matches our record.
    if (now.amountCents < t.amountCents) await driver.reverseTransfer({ transferId: sent.id, amountCents: t.amountCents - now.amountCents, key: `reverse:late:${t.id}` });
    await tx.update(T).set({ status: now.amountCents ? "paid" : "reversed", providerTransferId: sent.id, blockedReason: null, paidAt: new Date() }).where(eq(T.id, t.id));
    if (!now.amountCents) return;
    if (o.kind === "design") await tx.update(schema.projects).set({ stage: "settled" }).where(and(eq(schema.projects.id, o.projectId!), eq(schema.projects.stage, "approved")));
    const who = await userEmail(tx, t.payeeUserId);
    await notify(tx, t.payeeUserId, { title: `${money(now.amountCents)} is on its way to you`, body: o.title, href: o.kind === "print" ? "/maker/payouts" : "/designer/payouts" });
    await sendEmail(tx, { kind: "payout-sent", to: who.email, orderId, dedupeKey: `payout-sent:${t.id}`, subject: `You have been paid ${money(now.amountCents)}`, body: [`Your earnings from ${o.title} are now in your payout balance and will go to your bank on your normal payout schedule.`, ...(p.provider === "simulated" ? ["This is a simulated payout on a test site. No money moved."] : [])], action: { label: "See your payouts", url: site(o.kind === "print" ? "/maker/payouts" : "/designer/payouts") } });
  });
}

/** Everything finished: pay the provider and ask for a review. */
export async function finishOrder(tx: Conn, o: Order, by: { actor: "customer" | "system" | "staff"; userId?: string | null; message: string }): Promise<Order> {
  const done = await move(tx, o, "completed", by, { completedAt: new Date(), deliveredAt: o.deliveredAt ?? new Date() });
  if (o.kind === "print") await tx.update(schema.assignments).set({ status: "fulfilled" }).where(and(eq(schema.assignments.orderId, o.id), eq(schema.assignments.status, "accepted")));
  await oweProvider(tx, done);
  await sendEmail(tx, { kind: "review-invite", to: o.email, orderId: o.id, dedupeKey: `review-invite:${o.id}`, subject: `How did ${o.title} turn out?`, body: ["A short, honest review helps the next person choose, and helps good makers and designers get found."], action: { label: "Write a review", url: orderLink(o) } });
  return done;
}

/** Job: nobody confirmed, enough time has passed, and nothing is wrong. */
export async function autoComplete(orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    let o = await lockOrder(tx, orderId);
    // A newer delivery, or a settled problem, books its own later day. An older timer must not cut that short.
    if (!["dispatched", "delivered"].includes(o.status) || speakUpBy(o) > new Date() || (await hasOpenProblem(tx, orderId))) return;
    if (o.status === "dispatched") o = await move(tx, o, "delivered", { actor: "system", message: "The delivery window has passed, so we have marked this as delivered." }, { deliveredAt: new Date() });
    await finishOrder(tx, o, { actor: "system", message: o.kind === "design" ? `Nobody asked for changes within ${POLICY.designReviewDays} days, so the design counts as approved.` : "No problems were reported, so this order is finished." });
    if (o.kind === "design") {
      // Silence counts as approval of the newest printable file.
      const sent = await tx.select({ id: schema.files.id, name: schema.files.filename }).from(schema.projectDeliveries).innerJoin(schema.files, eq(schema.files.id, schema.projectDeliveries.fileId)).where(eq(schema.projectDeliveries.projectId, o.projectId!)).orderBy(desc(schema.projectDeliveries.version));
      await tx.update(schema.projects).set({ stage: "approved", approvedAt: new Date(), approvedFileId: sent.find((f) => formatFromName(f.name))?.id }).where(and(eq(schema.projects.id, o.projectId!), eq(schema.projects.stage, "delivered")));
    }
  });
}

/* ----------------------------------------------------------- payout accounts */

export async function startPayoutSetup(user: { id: string; email: string; name: string }, page: string): Promise<string> {
  const driver = payments();
  if (!driver) throw new Refused("Payouts are not connected on this site yet. You can finish the rest of your setup and come back.", 503);
  let [acct] = await db.select().from(PA).where(eq(PA.userId, user.id));
  if (!acct || acct.provider !== driver.name) {
    const { accountId } = await driver.createAccount({ userId: user.id, email: user.email, name: user.name });
    [acct] = await db.insert(PA).values({ userId: user.id, provider: driver.name, providerAccountId: accountId })
      .onConflictDoUpdate({ target: PA.userId, set: { provider: driver.name, providerAccountId: accountId, transfersActive: false, payoutsActive: false } }).returning();
  }
  const returnUrl = site(`${page}?back=1`);
  if (acct.transfersActive) return driver.dashboardUrl({ accountId: acct.providerAccountId, returnUrl });
  return driver.onboardingUrl({ accountId: acct.providerAccountId, returnUrl, refreshUrl: site(`${page}?again=1`) });
}

/** Someone just came back from Stripe. Ask where they are up to instead of waiting for the webhook. */
export async function freshAccount(userId: string): Promise<void> {
  const [acct] = await db.select().from(PA).where(eq(PA.userId, userId));
  if (acct && !acct.transfersActive) await syncPayoutAccount(acct.providerAccountId).catch((e) => console.error(JSON.stringify({ level: "warn", msg: "payout account check failed", error: describeError(e) })));
}

/** Reads the account's real state. Finishing setup releases anything that was waiting. */
export async function syncPayoutAccount(providerAccountId: string): Promise<void> {
  const [acct] = await db.select().from(PA).where(eq(PA.providerAccountId, providerAccountId));
  const driver = payments();
  if (!acct || !driver || driver.name !== acct.provider) return;
  const s = await driver.accountStatus(providerAccountId);
  await db.transaction(async (tx) => {
    await tx.update(PA).set(s).where(eq(PA.id, acct.id));
    if (!s.transfersActive) return;
    for (const t of await tx.select().from(T).where(and(eq(T.payeeUserId, acct.userId), eq(T.status, "blocked")))) await enqueue(tx, "payment.transfer", { orderId: t.orderId }, { dedupeKey: `transfer:${t.orderId}`, maxAttempts: 8 });
  });
}
