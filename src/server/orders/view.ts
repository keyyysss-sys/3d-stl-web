import { and, desc, eq, ne } from "drizzle-orm";
import { POLICY } from "../../config";
import { ALIKE, apart } from "../../lib/colour";
import { db, schema } from "../db";
import { openToAll, whileListed } from "../files/listed";
import type { Viewer } from "../files/service";
import { saidAbout } from "../quotes/manual";
import { forCustomer } from "../quotes/view";
import { getOrderFor, liveAssignment, O, refundsOf, type Order } from "./core";
import { comesBack, jobOf } from "./parcel";
import { CUSTOMER_CAN_CANCEL } from "./state";
import { whyStuck } from "./stuck";

type Reader = Viewer & { orderKeys?: Record<string, string> };

/** Everything the customer's order page shows. The maker's street address appears only when they need to go there. */
export async function orderView(viewer: Reader, code: string) {
  // Staff have their own page for this, so nobody reads a customer's page as if they were them.
  const o = await getOrderFor({ ...viewer, staff: false }, code);
  const [events, offer, [maker], [printer], [q], [review], refunds, [payment], [request], parcel, job] = await Promise.all([
    db.select().from(schema.orderEvents).where(and(eq(schema.orderEvents.orderId, o.id), eq(schema.orderEvents.customerVisible, true))).orderBy(desc(schema.orderEvents.createdAt)),
    liveAssignment(db, o.id),
    o.makerId ? db.select().from(schema.makers).where(eq(schema.makers.id, o.makerId)) : [],
    o.printerId ? db.select({ name: schema.printerModels.model, brand: schema.printerModels.manufacturer }).from(schema.printers).innerJoin(schema.printerModels, eq(schema.printerModels.id, schema.printers.modelId)).where(eq(schema.printers.id, o.printerId)) : [],
    o.quoteId ? db.select({ q: schema.quotes, material: schema.materials.name, imagePath: schema.designs.imagePath, imageFileId: whileListed(schema.designs.imageFileId), tint: schema.designs.tint, slug: whileListed(schema.designs.slug), shown: schema.designs.shownColour }).from(schema.quotes).innerJoin(schema.materials, eq(schema.materials.id, schema.quotes.materialId)).leftJoin(schema.designs, eq(schema.designs.id, schema.quotes.designId)).where(eq(schema.quotes.id, o.quoteId)) : [],
    db.select().from(schema.reviews).where(eq(schema.reviews.orderId, o.id)),
    refundsOf(db, o.id),
    db.select().from(schema.payments).where(eq(schema.payments.checkoutId, o.checkoutId)).orderBy(desc(schema.payments.createdAt)).limit(1),
    o.projectId ? db.select({ code: schema.designRequests.code }).from(schema.projects).innerJoin(schema.designRequests, eq(schema.designRequests.id, schema.projects.requestId)).where(eq(schema.projects.id, o.projectId)) : [],
    o.parcelId ? db.select({ code: O.code, title: O.title, status: O.status }).from(O).where(and(eq(O.parcelId, o.parcelId), ne(O.id, o.id))).orderBy(O.id) : [],
    jobOf(db, o),
  ]);
  const [asked] = offer?.status === "offered" ? await db.select({ name: schema.makers.displayName, slug: schema.makers.slug, into: schema.makers.into, mat: schema.makers.mat, suburb: schema.makers.suburb, state: schema.makers.state, isDemo: schema.makers.isDemo }).from(schema.makers).where(eq(schema.makers.id, offer.makerId)) : [];
  const threads = await db.select({ id: schema.threads.id, makerId: schema.threads.makerId, name: schema.makers.displayName, last: schema.threads.lastMessageAt, read: schema.threads.customerReadAt }).from(schema.threads).innerJoin(schema.makers, eq(schema.makers.id, schema.threads.makerId)).where(eq(schema.threads.orderId, o.id)).orderBy(desc(schema.threads.createdAt));
  const [analysis] = q ? await db.select({ meshFileId: schema.modelAnalyses.meshFileId, x: schema.modelAnalyses.sizeX, y: schema.modelAnalyses.sizeY, z: schema.modelAnalyses.sizeZ }).from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, q.q.modelFileId)) : [];
  const [stock] = q?.shown && q.q.colour && (o.printerId ?? q.q.printerId) ? await db.select({ colours: schema.printerMaterials.colours }).from(schema.printerMaterials).where(and(eq(schema.printerMaterials.printerId, (o.printerId ?? q.q.printerId)!), eq(schema.printerMaterials.materialId, q.q.materialId))) : [];
  const hex = stock?.colours.find((c) => c.name === q!.q.colour)?.hex;
  const going = o.delivery === "collect" && ["accepted", "printing", "ready"].includes(o.status) && maker;
  const openRefund = refunds.some((r) => ["requested", "approved", "processing"].includes(r.status)), owed = refunds.some((r) => r.owed), stuck = await whyStuck(db, o);
  return {
    /** Why nobody is making it. */ stuck, /** One maker worked out the price, so nobody else can take it. */ byHand: q?.q.basis === "manual", said: q ? await saidAbout(q.q) : null,
    order: { id: o.id, code: o.code, kind: o.kind, status: o.status, title: o.title, totalCents: o.totalCents, delivery: o.delivery, shipTo: o.shipTo, dispatchBy: o.dispatchBy, arriveFrom: o.arriveFrom, arriveTo: o.arriveTo, carrier: o.carrier, trackingNumber: o.trackingNumber, trackingUrl: o.trackingUrl, placedAt: o.placedAt, dispatchedAt: o.dispatchedAt, deliveredAt: o.deliveredAt, completedAt: o.completedAt, email: o.email, hasAccount: !!o.userId },
    price: forCustomer(o.price), requestCode: request?.code ?? null,
    /** Other prints that travel, or travelled, in the same parcel. */
    parcel, /** What comes back if they cancel this one now. Less than they paid when others in the parcel still need the postage. */ cancelCents: comesBack(o, job),
    maker: maker ? { name: maker.displayName, slug: maker.status === "active" ? maker.slug : null, into: maker.into, mat: maker.mat, suburb: maker.suburb, state: maker.state, isDemo: maker.isDemo } : null,
    printer: printer ? `${printer.brand} ${printer.name}` : null,
    asked: asked && offer ? { ...asked, respondBy: offer.respondBy } : null,
    pickup: going ? { address: `${maker.addressLine1}, ${maker.suburb} ${maker.state} ${maker.postcode}`, notes: maker.collectionNotes } : null,
    part: q ? { quantity: q.q.quantity, material: q.material, colour: q.q.colour, quality: q.q.quality, strength: q.q.strength, image: q.imagePath ?? (q.imageFileId ? `/api/files/${q.imageFileId}` : null), tint: q.tint, slug: q.slug, /** The picture shows one colour. Say so when the order is for another. */ otherColour: !!hex && !!q.shown && apart(hex, q.shown) > ALIKE, meshId: analysis?.meshFileId && (!q.q.designId || (await openToAll(analysis.meshFileId))) ? analysis.meshFileId : null, size: analysis?.x ? ([analysis.x, analysis.y!, analysis.z!] as [number, number, number]) : null } : null,
    events: events.map((e) => ({ id: e.id, at: e.createdAt, message: e.message, to: e.toStatus })),
    threadId: threads.find((t) => t.makerId === maker?.id)?.id ?? null,
    /** What was said with makers who had this job before. */
    earlier: threads.filter((t) => t.last && t.makerId !== maker?.id).map((t) => ({ id: t.id, name: t.name, unread: t.last! > (t.read ?? new Date(0)) })),
    review: review ? { rating: review.rating, body: review.body } : null,
    /** One that failed is only worth telling them about while they are still owed it. */
    refunds: refunds.filter((r) => r.status !== "failed" || r.owed).map((r) => ({ id: r.id, status: r.status, amountCents: r.amountCents, note: r.decisionNote, /** Not to their card. The note says how. */ byHand: r.status === "succeeded" && !r.providerRefundId })),
    /** A refund is not settled, so the maker is not paid yet. */ held: openRefund || owed,
    simulated: payment?.provider === "simulated", testMode: payment?.provider === "stripe" && payment.status !== "pending" && !payment.livemode,
    checkBy: o.deliveredAt ? new Date(o.deliveredAt.getTime() + POLICY.daysToCheck * 86_400_000) : null,
    can: {
      cancel: CUSTOMER_CAN_CANCEL.includes(o.status), wait: stuck?.why === "price", askAgain: stuck?.why === "slow",
      confirm: ["ready", "dispatched", "delivered"].includes(o.status) && !openRefund && !owed,
      report: ["printing", "ready", "dispatched", "delivered", "completed"].includes(o.status) && !openRefund,
      review: ["delivered", "completed"].includes(o.status) && !review && !!o.makerId, again: !!q && !(q.q.designId && !q.slug) && o.status !== "awaiting_payment",
    },
  };
}
export type OrderView = Awaited<ReturnType<typeof orderView>>;

/** The five things a customer waits for, with the day each one happened. */
export function printSteps(o: Pick<Order, "status" | "delivery"> , events: { to: string | null; at: Date }[]): { label: string; at: Date | null; state: "done" | "now" | "next" }[] {
  const collect = o.delivery === "collect";
  const path = [["finding_maker", "Paid"], ["accepted", "Accepted"], ["printing", "Printing"], collect ? ["ready", "Ready"] : ["dispatched", "Posted"], ["delivered", collect ? "Collected" : "Delivered"], ["completed", "Finished"]] as const;
  // A job that moved to another maker goes back to waiting, so only the latest visit to each step counts.
  const stopped = ["cancelled", "refunded"].includes(o.status);
  const holding = ["needs_customer", "waitlisted"].includes(o.status);
  const at = holding ? 0 : stopped ? -1 : path.findIndex(([s]) => s === o.status);
  // Events come newest first. "Paid" happened once, so it takes the first visit.
  const when = (s: string) => (s === "finding_maker" ? events.findLast((e) => e.to === s) : events.find((e) => e.to === s))?.at ?? null;
  const reached = stopped ? path.findLastIndex(([s]) => when(s)) : at;
  return path.map(([s, label], i) => ({ label, at: i <= reached ? when(s) : null, state: i < reached || o.status === "completed" || (stopped && i <= reached) ? "done" : i === reached ? "now" : "next" }));
}
