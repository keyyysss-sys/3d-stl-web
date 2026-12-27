import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { BRAND } from "../config";
import { db, schema } from "./db";
import { HOLDS_A_KEY } from "./email/outbox";
import { env } from "./env";

const { users: U, orders: O, checkouts: C, designRequests: R, quotes: Q, files: F, makers: M, printers: P, designers: De, projects: Pj, threads: T, messages: Ms, emails: E, reviews: Rv, reports: Rp, savedItems: S } = schema;

/** Never leaves the server: what opens a door, and numbers that only mean something to us. */
const PRIVATE = new Set(["accessTokenHash", "token", "password", "visitorId", "storageKey", "search", "publicLat", "publicLng"]);
const plain = <T extends object>(rows: T[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => !PRIVATE.has(k) && v !== null)));

/**
 * Everything we hold about somebody with an account, for the download on their settings page. What other people wrote is in it only
 * where it was written to them, and no customer's name or address is in a maker's copy. A new table with something about a person
 * in it belongs here, in close-account.ts and on the privacy page.
 */
export async function everythingAbout(userId: string) {
  const [me] = await db.select().from(U).where(eq(U.id, userId));
  const [[maker], [designer]] = await Promise.all([db.select().from(M).where(eq(M.userId, userId)), db.select().from(De).where(eq(De.userId, userId))]);
  const orders = db.select({ id: O.id }).from(O).where(eq(O.userId, userId)), briefs = db.select({ id: R.id }).from(R).where(eq(R.userId, userId));
  const printers = maker ? db.select({ id: P.id }).from(P).where(eq(P.makerId, maker.id)) : null;
  const theirThreads = db.select({ id: T.id }).from(T).where(or(inArray(T.orderId, orders), inArray(T.requestId, briefs), maker && eq(T.makerId, maker.id), designer && eq(T.designerId, designer.id)));
  const none: never[] = [];

  const customer = await Promise.all([
    db.select().from(schema.sessions).where(eq(schema.sessions.userId, userId)),
    db.select().from(schema.addresses).where(eq(schema.addresses.userId, userId)),
    db.select({
      code: O.code, kind: O.kind, status: O.status, title: O.title, email: O.email, customerName: O.customerName, totalCents: O.totalCents, delivery: O.delivery, shipTo: O.shipTo, destLat: O.destLat, destLng: O.destLng,
      carrier: O.carrier, trackingNumber: O.trackingNumber, createdAt: O.createdAt, placedAt: O.placedAt, dispatchedAt: O.dispatchedAt, deliveredAt: O.deliveredAt, completedAt: O.completedAt,
    }).from(O).where(eq(O.userId, userId)).orderBy(desc(O.createdAt)),
    db.select().from(C).where(eq(C.userId, userId)),
    db.select({ order: O.code, amountCents: schema.refunds.amountCents, status: schema.refunds.status, reason: schema.refunds.reason, createdAt: schema.refunds.createdAt }).from(schema.refunds).innerJoin(O, eq(O.id, schema.refunds.orderId)).where(eq(O.userId, userId)),
    db.select().from(R).where(eq(R.userId, userId)),
    db.select({
      id: Q.id, title: Q.title, status: Q.status, quantity: Q.quantity, material: Q.materialId, colour: Q.colour, suburb: Q.destSuburb, state: Q.destState, postcode: Q.destPostcode, lat: Q.destLat, lng: Q.destLng,
      askEmail: Q.askEmail, askNote: Q.askNote, totalCents: sql<number | null>`(${Q.price}->>'totalCents')::int`, createdAt: Q.createdAt, expiresAt: Q.expiresAt,
    }).from(Q).where(eq(Q.userId, userId)),
    db.select({ thread: Ms.threadId, from: Ms.sender, body: Ms.body, sentByYou: sql<boolean>`${Ms.senderUserId} is not distinct from ${userId}::uuid`, createdAt: Ms.createdAt }).from(Ms).where(or(inArray(Ms.threadId, theirThreads), eq(Ms.senderUserId, userId))).orderBy(asc(Ms.createdAt)),
    db.select({ rating: Rv.rating, body: Rv.body, name: Rv.authorName, status: Rv.status, order: O.code, createdAt: Rv.createdAt }).from(Rv).innerJoin(O, eq(O.id, Rv.orderId)).where(eq(O.userId, userId)),
    db.select({ reason: Rp.reason, status: Rp.status, createdAt: Rp.createdAt }).from(Rp).where(eq(Rp.reporterUserId, userId)),
    db.select({ designId: S.designId, designerId: S.designerId, printerId: S.printerId, createdAt: S.createdAt }).from(S).where(eq(S.userId, userId)),
    db.select({ title: schema.notifications.title, body: schema.notifications.body, readAt: schema.notifications.readAt, createdAt: schema.notifications.createdAt }).from(schema.notifications).where(eq(schema.notifications.userId, userId)),
    // Only what went to a mailbox they have shown they can read. A link that opens the account stays out, even one that was not sent yet.
    me.emailVerified ? db.select({ kind: E.kind, to: E.toEmail, subject: E.subject, text: E.textBody, status: E.status, sentAt: E.sentAt }).from(E).where(or(sql`lower(${E.toEmail}) = ${me.email.toLowerCase()}`, inArray(E.orderId, db.select({ id: O.id }).from(O).where(and(eq(O.userId, userId), sql`lower(${E.toEmail}) = lower(${O.email})`))))) : none,
    db.select({ id: F.id, filename: F.filename, purpose: F.purpose, contentType: F.contentType, bytes: F.bytes, createdAt: F.createdAt }).from(F).where(and(eq(F.ownerId, userId), eq(F.status, "stored"))),
    db.select({ address: schema.auditLog.target, changedAt: schema.auditLog.createdAt }).from(schema.auditLog).where(and(eq(schema.auditLog.actorUserId, userId), eq(schema.auditLog.action, "user.email"))),
  ]);
  const [sessions, addresses, bought, checkouts, refunds, requests, prices, messages, reviews, reports, saved, notices, emails, files, oldEmails] = customer;

  const [rates, machines, stock, jobs, services, skills, portfolio, proposals, projects, designs, reviewsOfThem, payouts, transfers] = await Promise.all([
    maker ? db.select().from(schema.makerShippingRates).where(eq(schema.makerShippingRates.makerId, maker.id)) : none,
    maker ? db.select().from(P).where(eq(P.makerId, maker.id)) : none,
    printers ? db.select().from(schema.printerMaterials).where(inArray(schema.printerMaterials.printerId, printers)) : none,
    printers ? db.select({ order: O.code, title: O.title, status: schema.assignments.status, earningsCents: schema.assignments.earningsCents, reason: schema.assignments.reason, createdAt: schema.assignments.createdAt }).from(schema.assignments).innerJoin(O, eq(O.id, schema.assignments.orderId)).where(inArray(schema.assignments.printerId, printers)) : none,
    designer ? db.select().from(schema.designerServices).where(eq(schema.designerServices.designerId, designer.id)) : none,
    designer ? db.select({ id: schema.designerSpecialisations.specialisationId }).from(schema.designerSpecialisations).where(eq(schema.designerSpecialisations.designerId, designer.id)) : none,
    designer ? db.select().from(schema.portfolioItems).where(eq(schema.portfolioItems.designerId, designer.id)) : none,
    designer ? db.select({ brief: R.code, status: schema.proposals.status, priceCents: schema.proposals.priceCents, scope: schema.proposals.scope, createdAt: schema.proposals.createdAt }).from(schema.proposals).innerJoin(R, eq(R.id, schema.proposals.requestId)).where(eq(schema.proposals.designerId, designer.id)) : none,
    designer ? db.select({ brief: R.code, title: R.title, stage: Pj.stage, dueOn: Pj.dueOn, createdAt: Pj.createdAt }).from(Pj).innerJoin(R, eq(R.id, Pj.requestId)).where(eq(Pj.designerId, designer.id)) : none,
    db.select().from(schema.designs).where(eq(schema.designs.creatorId, userId)),
    maker || designer ? db.select({ rating: Rv.rating, body: Rv.body, status: Rv.status, createdAt: Rv.createdAt }).from(Rv).where(or(maker && eq(Rv.makerId, maker.id), designer && eq(Rv.designerId, designer.id))) : none,
    db.select().from(schema.payoutAccounts).where(eq(schema.payoutAccounts.userId, userId)),
    db.select({ order: O.code, amountCents: schema.transfers.amountCents, commissionCents: schema.transfers.commissionCents, status: schema.transfers.status, paidAt: schema.transfers.paidAt, createdAt: schema.transfers.createdAt }).from(schema.transfers).innerJoin(O, eq(O.id, schema.transfers.orderId)).where(eq(schema.transfers.payeeUserId, userId)),
  ]);

  return {
    about: {
      from: BRAND.name, madeAt: new Date(),
      notes: [
        "Amounts are in Australian cents and times are in UTC.",
        "Your password is not in here. We only keep a scrambled form of it that cannot be turned back.",
        "Stripe holds your card or bank details. We never see them.",
        "Notes our staff wrote while they looked into a problem are not in here. Write to us if you want to know about those.",
      ],
    },
    account: plain([me])[0], signedInOn: plain(sessions), earlierEmails: oldEmails, addresses: plain(addresses),
    orders: plain(bought), paymentPages: plain(checkouts), refunds: plain(refunds), briefs: plain(requests), prices: plain(prices), messages: plain(messages),
    reviewsYouWrote: plain(reviews), reportsYouSent: plain(reports), saved: plain(saved), notices: plain(notices),
    emails: plain(emails.map((e) => (HOLDS_A_KEY.has(e.kind) ? { ...e, text: "Left out because it held a private link." } : e))),
    files: files.map((f) => ({ ...f, download: `${env().APP_URL}/api/files/${f.id}` })),
    ...(maker && { workshop: { ...plain([maker])[0], postage: plain(rates), printers: plain(machines).map((p) => ({ ...p, materials: plain(stock.filter((m) => m.printerId === p.id)) })), jobs: plain(jobs) } }),
    ...(designer && { designer: { ...plain([designer])[0], specialities: skills.map((s) => s.id), services: plain(services), portfolio: plain(portfolio), quotes: plain(proposals), projects: plain(projects) } }),
    ...(designs.length > 0 && { designsYouListed: plain(designs) }),
    ...(reviewsOfThem.length > 0 && { reviewsAboutYou: plain(reviewsOfThem) }),
    ...(payouts.length + transfers.length > 0 && { payments: { accounts: plain(payouts), received: plain(transfers) } }),
  };
}
