import { and, eq, gt, isNull, ne, notInArray, sql } from "drizzle-orm";
import { money } from "../../lib/format";
import { notApproved, SENT_BACK, SETUP_PAGE, SUSPENDED, WORK_PAGE } from "../../ui/words";
import { db, schema, type Tx } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";
import { getFile } from "../files/service";
import { enqueue } from "../jobs/queue";
import { originalOf, resizedCopy } from "../mesh/resize";
import { lookAtWaiting, moveJobOn, onHold, withdrawOffers } from "../orders/assign";
import { closeAttemptsToHire } from "../orders/attempts";
import { hasOpenProblem, lockOrder, logEvent, move, refundsOf, site, userEmail } from "../orders/core";
import { decideRefund, stopWork } from "../orders/customer";
import { resume } from "../orders/finish";
import { askAround, jobOf, leaveParcel } from "../orders/parcel";
import { whyStuck } from "../orders/stuck";
import { payNow } from "../payments/queue";
import { clawBack, finishOrder, openRefund, refundedSoFar, sendRefundAgain, settleByHand, tellProvider } from "../payments/service";
import { canPartRefund } from "../payments/split";
import { tellNobody } from "../requests/asked";
import type { Role } from "../auth/viewer";

export type Staff = { id: string; role: Role };

/** Money, roles and suspensions need an administrator. Support can do everything else. */
function adminOnly(s: Staff): void {
  if (s.role !== "admin") throw new Refused("Only an administrator can do that.", 403);
}
function staffOnly(s: Staff): void {
  if (s.role !== "admin" && s.role !== "support") throw new Refused("We could not find that page.", 404);
}
async function audit(tx: Tx, s: Staff, action: string, target: string, detail = ""): Promise<void> {
  await tx.insert(schema.auditLog).values({ actorUserId: s.id, action, target, detail });
}

type Decision = { approve: boolean; note: string };
const need = (d: Decision) => {
  if (!d.approve && d.note.trim().length < 5) throw new Refused("Say why, so they know what to change.");
};

export async function reviewProvider(s: Staff, kind: "maker" | "designer", id: string, d: Decision): Promise<void> {
  staffOnly(s);
  need(d);
  await db.transaction(async (tx) => {
    const table = kind === "maker" ? schema.makers : schema.designers;
    const [p] = await tx.update(table).set({ status: d.approve ? "active" : "draft" }).where(and(eq(table.id, id), eq(table.status, "pending_review"))).returning({ userId: table.userId, name: table.displayName });
    if (!p) throw new Refused("This profile has already been reviewed.", 409);
    const who = await userEmail(tx, p.userId);
    const page = d.approve ? (kind === "maker" ? "/maker" : "/designer") : SETUP_PAGE[kind];
    if (d.approve && kind === "maker") await lookAtWaiting(tx);
    await audit(tx, s, `${kind}.${d.approve ? "approved" : "returned"}`, p.name, d.note);
    await notify(tx, p.userId, { title: d.approve ? "Your profile is live" : SENT_BACK, body: d.note, href: page });
    await sendEmail(tx, {
      kind: "provider-reviewed", to: who.email, dedupeKey: `provider-reviewed:${id}:${Date.now()}`, subject: d.approve ? "Your profile is live" : SENT_BACK,
      body: d.approve ? [kind === "maker" ? "Customers can find you as soon as one of your printers has been checked too." : "Customers can now find you and send you briefs.", ...(d.note ? [d.note] : [])] : [d.note, "Make the change and send it to us again whenever you are ready."],
      action: { label: d.approve ? "Open your dashboard" : "Edit your profile", url: site(page) },
    });
  });
}

export async function reviewPrinter(s: Staff, id: string, d: Decision): Promise<void> {
  staffOnly(s);
  need(d);
  await db.transaction(async (tx) => {
    const [p] = await tx.update(schema.printers).set({ verification: d.approve ? "verified" : "rejected" }).where(and(eq(schema.printers.id, id), eq(schema.printers.verification, "pending"))).returning();
    if (!p) throw new Refused("This printer has already been checked.", 409);
    const [m] = await tx.select().from(schema.makers).where(eq(schema.makers.id, p.makerId));
    const who = await userEmail(tx, m.userId);
    await audit(tx, s, `printer.${d.approve ? "verified" : "rejected"}`, `${m.displayName}: ${p.nickname}`, d.note);
    await notify(tx, m.userId, { title: d.approve ? `${p.nickname} has been checked` : notApproved(p.nickname), body: d.note, href: "/maker/printers" });
    await sendEmail(tx, { kind: "provider-reviewed", to: who.email, dedupeKey: `printer-reviewed:${id}:${Date.now()}`, subject: d.approve ? `${p.nickname} can take orders` : notApproved(p.nickname), body: [d.approve ? "We checked its details and it can now be matched with orders." : d.note], action: { label: "See your printers", url: site("/maker/printers") } });
    if (d.approve) await lookAtWaiting(tx);
  });
}

export async function setSuspended(s: Staff, kind: "maker" | "designer", id: string, suspended: boolean, note: string): Promise<void> {
  adminOnly(s);
  if (note.trim().length < 5) throw new Refused("Say why. They see this.");
  await db.transaction(async (tx) => {
    const table = kind === "maker" ? schema.makers : schema.designers;
    const [p] = await tx.update(table).set({ status: suspended ? "suspended" : "pending_review" }).where(and(eq(table.id, id), suspended ? ne(table.status, "suspended") : eq(table.status, "suspended"))).returning({ userId: table.userId, name: table.displayName });
    if (!p) throw new Refused("Nothing to change.", 409);
    if (suspended && kind === "maker") {
      await withdrawOffers(tx, { makerId: id });
      // Anybody still waiting for this maker's own price should hear that there is no point.
      await lookAtWaiting(tx);
    }
    if (suspended && kind === "designer") await tellNobody(tx, { designerId: id });
    await audit(tx, s, `${kind}.${suspended ? "suspended" : "unsuspended"}`, p.name, note);
    const title = suspended ? SUSPENDED[kind] : "You are no longer suspended", who = await userEmail(tx, p.userId);
    await notify(tx, p.userId, { title, body: note, href: WORK_PAGE[kind] });
    await sendEmail(tx, {
      kind: "provider-reviewed", to: who.email, dedupeKey: `suspended:${id}:${Date.now()}`, subject: title,
      body: [note, suspended ? `You will not get new ${kind === "maker" ? "jobs" : "briefs"}. Finish the work you have already taken on, unless we tell you otherwise. If you think this is wrong, reply to this email.` : "We check your details once more, then customers can find you again."],
      action: { label: "Open your dashboard", url: site(WORK_PAGE[kind]) },
    });
  });
  if (suspended && kind === "designer") await closeAttemptsToHire(id);
}

export async function reviewDesign(s: Staff, id: string, d: Decision): Promise<void> {
  staffOnly(s);
  need(d);
  await db.transaction(async (tx) => {
    const D = schema.designs;
    const [design] = await tx.select().from(D).where(eq(D.id, id)).for("update");
    if (!design) throw new Refused("We could not find that design.", 404);
    if (design.status === (d.approve ? "published" : "hidden")) throw new Refused(`This design is already ${d.approve ? "listed" : "off the site"}.`, 409);
    if (d.approve) {
      const [a] = design.modelFileId ? await tx.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, design.modelFileId)) : [];
      if (design.modelFileId && a?.status !== "ready") throw new Refused("The 3D file has not been read successfully yet, so it cannot be published.", 409);
      // A listing promises "print this", so it must be something a printer on the site can make.
      const wrong = a?.issues.find((i) => i.severity === "blocking" || i.code === "tiny");
      if (wrong) throw new Refused(`Nobody could print this as it is. ${wrong.message}`, 409);
    }
    await tx.update(D).set({ status: d.approve ? "published" : "hidden", publishedAt: d.approve ? (design.publishedAt ?? new Date()) : design.publishedAt, ...(!d.approve && { featuredRank: null }) }).where(eq(D.id, id));
    await audit(tx, s, `design.${d.approve ? "published" : "hidden"}`, design.title, d.note);
    if (design.creatorId) {
      const who = await userEmail(tx, design.creatorId);
      await notify(tx, design.creatorId, { title: d.approve ? `${design.title} is listed` : `${design.title} is not listed`, body: d.note, href: d.approve ? `/designs/${design.slug}` : "/account/designs" });
      await sendEmail(tx, { kind: "listing-reviewed", to: who.email, dedupeKey: `listing-reviewed:${id}:${Date.now()}`, subject: d.approve ? `${design.title} is listed` : `${design.title} is not listed`, body: [d.approve ? "People can now find it and have it printed." : d.note], action: { label: d.approve ? "See the listing" : "See your designs", url: site(d.approve ? `/designs/${design.slug}` : "/account/designs") } });
    }
  });
}

/** Lists an imported model at a size that can be printed. The source file is kept, and the listing says we changed it. */
export async function resizeDesign(s: Staff, id: string, longestMm: number): Promise<void> {
  staffOnly(s);
  await db.transaction(async (tx) => {
    const D = schema.designs;
    const [d] = await tx.select().from(D).where(eq(D.id, id)).for("update");
    if (!d?.modelFileId) throw new Refused("We could not find that design.", 404);
    if (d.creatorId) throw new Refused("This belongs to the person who listed it. Send it back and ask them to change the size.", 409);
    if (d.licenceId.endsWith("-nd")) throw new Refused("This licence does not allow changes, and that includes the size.", 409);
    const original = await originalOf(tx, (await getFile(d.modelFileId, tx))!);
    const [a] = await tx.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, original.id));
    if (a?.status !== "ready") throw new Refused("The 3D file has not been read yet.", 409);
    const factor = Math.round((longestMm / Math.max(a.sizeX!, a.sizeY!, a.sizeZ!)) * 1e6) / 1e6;
    const copy = await resizedCopy(tx, original, factor, `${longestMm} mm`);
    await tx.update(D).set({ modelFileId: copy.id }).where(eq(D.id, id));
    await audit(tx, s, "design.resized", d.title, `Longest side ${longestMm} mm`);
  });
}

/** Puts a design on the homepage in a given position, or takes it off. */
export async function featureDesign(s: Staff, id: string, rank: number | null): Promise<void> {
  staffOnly(s);
  await db.transaction(async (tx) => {
    const [d] = await tx.update(schema.designs).set({ featuredRank: rank }).where(and(eq(schema.designs.id, id), eq(schema.designs.status, "published"))).returning();
    if (!d) throw new Refused("Only published designs can be featured.", 409);
    await audit(tx, s, rank === null ? "design.unfeatured" : "design.featured", d.title, rank === null ? "" : `Position ${rank}`);
  });
}

export async function moderateReview(s: Staff, id: string, hide: boolean, note: string): Promise<void> {
  staffOnly(s);
  if (hide && note.trim().length < 5) throw new Refused("Say why. A review should be hidden only when it breaks the rules, not because it is negative.");
  await db.transaction(async (tx) => {
    const [r] = await tx.update(schema.reviews).set({ status: hide ? "hidden" : "published" }).where(eq(schema.reviews.id, id)).returning();
    if (!r) throw new Refused("We could not find that review.", 404);
    await tx.update(schema.reports).set({ status: hide ? "actioned" : "dismissed" }).where(and(eq(schema.reports.reviewId, id), eq(schema.reports.status, "open")));
    await audit(tx, s, hide ? "review.hidden" : "review.restored", id, note);
  });
}

export async function closeReport(s: Staff, id: string, actioned: boolean): Promise<void> {
  staffOnly(s);
  await db.transaction(async (tx) => {
    const [r] = await tx.update(schema.reports).set({ status: actioned ? "actioned" : "dismissed" }).where(and(eq(schema.reports.id, id), eq(schema.reports.status, "open"))).returning();
    if (!r) throw new Refused("This report has already been closed.", 409);
    if (r.orderId && !actioned) {
      const o = await lockOrder(tx, r.orderId);
      if (o.status === "finding_maker" || o.status === "waitlisted") {
        for (const x of await jobOf(tx, o)) await logEvent(tx, x.id, { actor: "staff", userId: s.id, message: x.id === o.id ? "We have checked your file and it is fine to print." : `We have checked ${o.title} and it is fine to print, so this parcel can go ahead.` });
        await askAround(tx, o);
      }
    }
    await audit(tx, s, actioned ? "report.actioned" : "report.dismissed", id, r.reason.slice(0, 200));
  });
}

export async function answerRefund(s: Staff, refundId: string, i: { approve: boolean; amountCents: number; note: string }): Promise<void> {
  adminOnly(s);
  await db.transaction(async (tx) => {
    await decideRefund(s.id, refundId, i, tx);
    await audit(tx, s, i.approve ? "refund.approved" : "refund.declined", refundId, `${i.approve ? money(i.amountCents) : ""} ${i.note}`.trim());
  });
}

/** A refund did not go through. Tries the same one again. */
export async function resendRefund(s: Staff, refundId: string): Promise<void> {
  adminOnly(s);
  await db.transaction(async (tx) => audit(tx, s, "refund.sent-again", (await sendRefundAgain(tx, refundId, s.id)).code));
}

/** A refund failed and we got the money to them some other way, such as a bank transfer. Closes it, and the customer is told how. */
export async function refundedByHand(s: Staff, refundId: string, how: string): Promise<void> {
  adminOnly(s);
  if (how.trim().length < 5) throw new Refused("Say how they got the money. The customer will see this.");
  await db.transaction(async (tx) => {
    const o = await settleByHand(tx, refundId, s.id, how.trim());
    await audit(tx, s, "refund.by-hand", o.code, how.trim());
  });
}

/** Tries a payment that failed again now, for when staff have fixed what stopped it. */
export async function payAgain(s: Staff, orderId: string): Promise<void> {
  adminOnly(s);
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    await payNow(tx, orderId);
    await audit(tx, s, "transfer.retried", o.code);
  });
}

/**
 * Refund without a customer request, for example when a maker reports a problem themselves. A full refund also stops the work.
 * `again` means our answer to an earlier try never reached them. If that one did arrive, this must not send the money twice.
 */
export async function refundOrder(s: Staff, orderId: string, amountCents: number, note: string, again = false): Promise<void> {
  adminOnly(s);
  if (note.trim().length < 5) throw new Refused("Say why. The customer will see this.");
  await db.transaction(async (tx) => {
    if ((await refundsOf(tx, orderId)).some((r) => r.owed)) throw new Refused("A refund on this order did not go through. Send that one again first, or record how else they got it.", 409);
    const found = await lockOrder(tx, orderId);
    const R = schema.refunds;
    const sent = again && (await tx.select({ id: R.id }).from(R).where(and(eq(R.orderId, orderId), eq(R.decidedBy, s.id), eq(R.amountCents, amountCents), eq(R.reason, note), gt(R.createdAt, new Date(Date.now() - 3600_000)))));
    if (sent && sent.length) return;
    const o = await leaveParcel(tx, found, { actor: "staff", userId: s.id });
    if (o.status === "refunded") throw new Refused("The customer already has all their money back for this order.", 409);
    const all = amountCents === o.totalCents - (await refundedSoFar(tx, o.id));
    if (!all && !canPartRefund(o)) throw new Refused("This can still move to another maker, who has to be paid in full. Refund all of it, or wait until it has been posted.", 409);
    await openRefund(tx, o, { amountCents, reason: note, by: "staff", approved: true, decidedBy: s.id });
    const said = `Our team is refunding ${money(amountCents)}. ${note}`;
    if (!(all && (await stopWork(tx, o, s.id, said)))) await logEvent(tx, orderId, { actor: "staff", userId: s.id, message: said });
    await notify(tx, o.userId, { title: `We are refunding ${money(amountCents)} for ${o.title}`, body: note, href: `/orders/${o.code}` });
    await audit(tx, s, "order.refunded", o.code, `${money(amountCents)}: ${note}`);
  });
}

/** The customer has it and has gone quiet, or a collection was never marked. Finishes the order so the maker or designer is paid. */
export async function finishForThem(s: Staff, orderId: string, note: string): Promise<void> {
  adminOnly(s);
  if (note.trim().length < 5) throw new Refused("Say why. This goes on the order.");
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (o.kind !== "print" || !["ready", "dispatched", "delivered"].includes(o.status)) throw new Refused("Only an order that has been posted, handed over or is ready to collect can be finished here.", 409);
    if (await hasOpenProblem(tx, orderId)) throw new Refused("There is an open refund or dispute on this order. Settle that first.", 409);
    await finishOrder(tx, o, { actor: "staff", userId: s.id, message: `Our team marked this as finished. ${note}` });
    await audit(tx, s, "order.finished", o.code, note);
  });
}

/** Sends an order back out to makers, taking it off anyone who has it. */
export async function lookAgain(s: Staff, orderId: string): Promise<void> {
  staffOnly(s);
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (o.kind !== "print" || !["finding_maker", "needs_customer", "waitlisted", "accepted", "printing"].includes(o.status)) throw new Refused("This order can no longer move to another maker.", 409);
    if (await onHold(tx, await jobOf(tx, o))) throw new Refused("Someone reported this file. Decide that first.", 409);
    const stuck = await whyStuck(tx, o);
    if (stuck?.why === "theirs") throw new Refused(`${stuck.maker} worked this price out by hand and cannot take it, so nobody else can. The customer can cancel it, or an administrator can refund it.`, 409);
    await moveJobOn(tx, o, s.id);
    await audit(tx, s, "order.rematched", o.code);
  });
}

/** A dispute was lost, so the bank has given the customer their money back. Decides whether the maker or designer is still paid. */
export async function decideDispute(s: Staff, id: string, pay: boolean, note: string): Promise<void> {
  adminOnly(s);
  if (note.trim().length < 5) throw new Refused("Say why. This is kept in the staff log.");
  await db.transaction(async (tx) => {
    const D = schema.disputes;
    const [d] = await tx.update(D).set({ decision: pay ? "pay" : "withhold", decidedBy: s.id, decidedAt: new Date() }).where(and(eq(D.id, id), eq(D.status, "lost"), isNull(D.decision))).returning();
    if (!d) throw new Refused("This dispute is still open, or has already been decided.", 409);
    const [p] = await tx.select().from(schema.payments).where(eq(schema.payments.id, d.paymentId));
    for (const { id: orderId } of await tx.select({ id: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.checkoutId, p.checkoutId), notInArray(schema.orders.status, ["cancelled", "refunded"])))) {
      let o = await lockOrder(tx, orderId);
      if (pay) {
        await logEvent(tx, o.id, { actor: "staff", userId: s.id, message: `The bank returned this payment to the customer. The ${o.kind === "print" ? "maker" : "designer"} is still paid. ${note}`, customerVisible: false });
        await resume(tx, o);
        continue;
      }
      await tellProvider(tx, o, true, `dispute:${d.id}`);
      o = await move(tx, o, "refunded", { actor: "staff", userId: s.id, message: "Your bank returned this payment to you, so this order is closed." });
      await clawBack(tx, o, `dispute:${d.id}`);
    }
    await audit(tx, s, pay ? "dispute.paid-anyway" : "dispute.withheld", d.providerDisputeId, note);
  });
}

export async function addOrderNote(s: Staff, orderId: string, note: string, customerVisible: boolean): Promise<void> {
  staffOnly(s);
  if (note.trim().length < 2) throw new Refused("Write a note first.");
  await db.transaction((tx) => logEvent(tx, orderId, { actor: "staff", userId: s.id, message: note.trim().slice(0, 1000), customerVisible }));
}

export async function setSource(s: Staff, id: string, enabled: boolean): Promise<void> {
  adminOnly(s);
  await db.transaction(async (tx) => {
    const [src] = await tx.select().from(schema.designSources).where(eq(schema.designSources.id, id));
    if (!src) throw new Refused("We could not find that source.", 404);
    if (enabled && src.kind === "link_only") throw new Refused(`${src.name} does not allow automatic imports. ${src.permission}`, 409);
    await tx.update(schema.designSources).set({ enabled }).where(eq(schema.designSources.id, id));
    await audit(tx, s, enabled ? "source.enabled" : "source.disabled", src.name);
  });
}
export async function syncNow(s: Staff, id: string): Promise<void> {
  staffOnly(s);
  await db.transaction(async (tx) => {
    const [src] = await tx.select().from(schema.designSources).where(eq(schema.designSources.id, id));
    if (!src?.enabled || !src.syncEveryHours) throw new Refused("This source is not one we import from.", 409);
    await enqueue(tx, "design.sync", { sourceId: id }, { dedupeKey: `sync:${id}`, maxAttempts: 3 });
    await audit(tx, s, "source.synced", src.name);
  });
}

export async function setRole(s: Staff, userId: string, role: Role): Promise<void> {
  adminOnly(s);
  if (userId === s.id) throw new Refused("You cannot change your own role. Ask another administrator.");
  await db.transaction(async (tx) => {
    const [u] = await tx.update(schema.users).set({ role }).where(eq(schema.users.id, userId)).returning();
    if (!u) throw new Refused("We could not find that person.", 404);
    // A changed role should not wait for an old session to run out.
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
    await audit(tx, s, "user.role", u.email, role);
  });
}

/** Sends an email that was held while Resend was not connected, or retries a failed one. */
export async function sendHeldEmail(s: Staff, id: string): Promise<void> {
  staffOnly(s);
  if (!env().RESEND_API_KEY) throw new Refused("Resend is not connected, so nothing can be sent yet.", 409);
  await db.transaction(async (tx) => {
    const [m] = await tx.update(schema.emails).set({ status: "queued", lastError: null }).where(and(eq(schema.emails.id, id), sql`${schema.emails.status} in ('held', 'failed')`)).returning();
    if (!m) throw new Refused("That email has already been sent.", 409);
    if (!m.html) throw new Refused("This one held a private link, which we do not keep once it is sent. Ask the person to press the button on the site again, and they get a new one.", 409);
    await enqueue(tx, "email.send", { emailId: id }, { dedupeKey: `email:${id}`, maxAttempts: 6 });
    await audit(tx, s, "email.sent-again", `${m.kind} to ${m.toEmail}`);
  });
}

export async function retryJob(s: Staff, id: string): Promise<void> {
  adminOnly(s);
  await db.transaction(async (tx) => {
    const [j] = await tx.update(schema.jobs).set({ status: "queued", attempts: 0, runAt: new Date(), lastError: null, finishedAt: null }).where(and(eq(schema.jobs.id, id), eq(schema.jobs.status, "dead"))).returning();
    if (!j) throw new Refused("That job is not waiting for a retry.", 409);
    await audit(tx, s, "job.retried", `${j.kind} ${id}`);
  });
}
