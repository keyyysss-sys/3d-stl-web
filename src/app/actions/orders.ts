"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { attempt, f, read, type State } from "@/server/action";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { Refused } from "@/server/errors";
import { limit } from "@/server/limits";
import { sendMessage } from "@/server/messages/service";
import { getOrderFor } from "@/server/orders/core";
import { cancelOrder, confirmReceived, DESIGN_PROBLEMS, keepWaiting, PROBLEMS, reportProblem } from "@/server/orders/customer";
import { getPlace } from "@/server/place";
import { createQuote, updateQuote } from "@/server/quotes/service";
import { leaveReview, reportContent } from "@/server/reviews/service";
import { track } from "@/server/track";

/** The person who bought it, signed in or holding the private link. Staff use their own tools instead. */
async function mine(form: FormData) {
  const { code } = read(form, { code: f.text("order", 20) });
  const v = await getViewer();
  return { v, by: { userId: v.userId }, order: await getOrderFor({ ...v, staff: false }, code) };
}
const change = (fn: (m: Awaited<ReturnType<typeof mine>>, form: FormData) => Promise<string | void>) => async (_: State, form: FormData): Promise<State> =>
  attempt(async () => {
    const said = await fn(await mine(form), form);
    refresh();
    return said;
  });

const cancelIt = change(async ({ order, by }) => { await cancelOrder(order.id, by); });
const waitForIt = change(async ({ order, by }) => { await keepWaiting(order.id, by); });
const gotIt = change(async ({ order, by }) => { await confirmReceived(order.id, by); });
const problem = change(async ({ order, by }, form) => {
  const i = read(form, { problem: f.pick([...PROBLEMS, ...DESIGN_PROBLEMS], "Choose what went wrong."), detail: f.text("a short description", 2000, 10) });
  await reportProblem(order.id, by, i);
});
const rate = change(async ({ v, order }, form) => {
  const i = read(form, { rating: f.whole("a rating", 1, 5), body: f.maybe(2000) });
  await leaveReview(v, order.code, { rating: i.rating, body: i.body ?? "" });
});

export async function cancel(s: State, form: FormData) { return cancelIt(s, form); }
export async function wait(s: State, form: FormData) { return waitForIt(s, form); }
export async function received(s: State, form: FormData) { return gotIt(s, form); }
export async function reportOrder(s: State, form: FormData) { return problem(s, form); }
export async function review(s: State, form: FormData) { return rate(s, form); }

export async function send(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { threadId: f.id(), body: f.maybe(5000), fileIds: f.ids() });
    const v = await getViewer();
    await limit(`message:${v.userId ?? v.visitorId}`, 60, 3600);
    await sendMessage(v, i.threadId, { body: i.body ?? "", fileIds: i.fileIds });
    refresh();
  });
}

export async function reportThis(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { kind: f.pick(["review", "design"]), id: f.id(), reason: f.text("a reason", 1000, 5) });
    const v = await getViewer();
    await limit(`report:${v.visitorId ?? v.userId}`, 10, 86_400);
    await reportContent(v, i.kind === "review" ? { reviewId: i.id } : { designId: i.id }, i.reason);
    return "Thank you. A person will look at this.";
  });
}

/** Same part, same settings, today's price. */
export async function orderAgain(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { v, order } = await mine(form);
    const [q] = order.quoteId ? await db.select().from(schema.quotes).where(eq(schema.quotes.id, order.quoteId)) : [];
    if (!q) throw new Refused("This order cannot be repeated.");
    const [listed] = q.designId ? await db.select({ id: schema.designs.id }).from(schema.designs).where(and(eq(schema.designs.id, q.designId), eq(schema.designs.status, "published"))) : [];
    const from = q.projectId ? { projectId: q.projectId } : listed ? { designId: listed.id } : { fileId: q.modelFileId };
    const id = await createQuote(v, from, await getPlace());
    await updateQuote(v, id, {
      quantity: q.quantity, materialId: q.materialId, colour: q.colour, quality: q.quality, strength: q.strength, supports: q.supports, delivery: q.delivery,
      ...(q.destLat !== null && q.destLng !== null && { destination: { suburb: q.destSuburb!, state: q.destState!, postcode: q.destPostcode!, lat: q.destLat, lng: q.destLng, precision: q.destPrecision ?? "locality" } }),
    });
    await track(v.visitorId, "print_design", "none", id);
    redirect(`/quote/${id}`);
  });
}
