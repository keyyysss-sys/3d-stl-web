"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { attempt, explain, f, read, type State } from "@/server/action";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { setInBag } from "@/server/bag";
import type { Viewer } from "@/server/files/service";
import { Refused } from "@/server/errors";
import { searchPlaces } from "@/server/geo";
import { limit } from "@/server/limits";
import { askForPlaces, checkoutQuotes } from "@/server/orders/checkout";
import { getPlace, setPlace } from "@/server/place";
import { chooseManualQuote, requestManualQuote, writeAboutPrice } from "@/server/quotes/manual";
import { createQuote, getQuote, removeQuote, setUnits, updateQuote, type QuotePatch } from "@/server/quotes/service";
import { quoteView, type QuoteView } from "@/server/quotes/view";
import { setSaved } from "@/server/saved";
import { journeyOf, track } from "@/server/track";

async function placeFrom(text: string) {
  const [p] = await searchPlaces(text, 1);
  if (!p) throw new Refused("We could not find that suburb. Choose one from the list as you type.");
  return p;
}

export async function choosePlace(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { place } = read(form, { place: f.text("a suburb or postcode", 80, 2) });
    await setPlace(await placeFrom(place));
    refresh();
  });
}

/** Working out a price takes the slicer a while, so nobody gets to ask for thousands. */
async function mayAskPrice(v: Viewer) {
    await limit(`quote:${v.visitorId ?? v.userId}`, 120, 3600);
    await limit(`quote:${await clientIp()}`, 1000, 3600);
}

/** Journey A. One press from a listing to a priced page. */
export async function printDesign(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { designId } = read(form, { designId: f.id() });
    const v = await getViewer();
    await mayAskPrice(v);
    const id = await createQuote(v, { designId }, await getPlace());
    await track(v.visitorId, "print_design", "design", id);
    redirect(`/quote/${id}`);
  });
}

/** Journey B. Called as soon as an upload finishes. */
export async function quoteUpload(fileId: string, wanted?: { printerId: string; slug: string }): Promise<{ url: string } | { error: string }> {
  try {
    const v = await getViewer();
    await mayAskPrice(v);
    const id = await createQuote(v, { fileId: z.uuid().parse(fileId) }, await getPlace(), wanted && z.uuid().parse(wanted.printerId));
    return { url: `/quote/${id}${wanted ? `?with=${encodeURIComponent(z.string().max(80).parse(wanted.slug))}` : ""}` };
  } catch (e) {
    return { error: explain(e).error! };
  }
}

/** Journey C. A finished design goes to a printer with nothing re-uploaded. */
export async function printProject(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { projectId } = read(form, { projectId: f.id() }), v = await getViewer();
    await mayAskPrice(v);
    redirect(`/quote/${await createQuote(v, { projectId }, await getPlace())}`);
  });
}

const Patch = z.object({
  quantity: z.number().int().min(1).max(500), materialId: z.string().max(20), colour: z.string().max(40).nullable(), quality: z.enum(["fast", "standard", "fine"]), strength: z.enum(["display", "everyday", "strong"]),
  supports: z.boolean(), printerId: z.uuid().nullable(), delivery: z.enum(["ship", "collect"]), shippingRateId: z.string().max(80).nullable(), place: z.string().max(80),
  units: z.enum(["mm", "cm", "in", "m"]),
}).partial();
export type Change = z.infer<typeof Patch>;

export async function changeQuote(id: string, change: Change): Promise<{ view: QuoteView } | { error: string }> {
  try {
    const { place, units, ...rest } = Patch.parse(change);
    const patch: QuotePatch = { ...rest };
    // A different material comes in different colours.
    if (rest.materialId) patch.colour = null;
    if (place) {
      const p = await placeFrom(place);
      await setPlace(p);
      patch.destination = { ...p, precision: "locality" };
    }
    const v = await getViewer();
    await limit(`change:${v.visitorId ?? v.userId}`, 400, 3600);
    await limit(`change:${await clientIp()}`, 4000, 3600);
    if (units) {
      await limit(`units:${v.visitorId ?? v.userId}`, 30, 3600);
      await setUnits(v, z.uuid().parse(id), units);
    } else await updateQuote(v, z.uuid().parse(id), patch);
    return { view: await quoteView(v, id) };
  } catch (e) {
    return { error: explain(e).error! };
  }
}

export async function toggleBag(id: string, inBag: boolean): Promise<State> {
  return attempt(async () => {
    const v = await getViewer();
    await limit(`bag:${v.visitorId ?? v.userId}`, 300, 3600);
    await setInBag(v, z.uuid().parse(id), inBag);
    if (inBag) await track(v.visitorId, "bag_add", journeyOf(await getQuote(v, id)), id);
    refresh();
  });
}

/** On the account page, for a price nobody has ordered. */
export async function deletePrice(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const { id } = read(form, { id: f.id() });
    const v = await getViewer();
    await limit(`bag:${v.visitorId ?? v.userId}`, 300, 3600);
    await removeQuote(v, id);
    refresh();
    return "Deleted.";
  });
}

export async function askMakers(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { quoteId: f.id(), note: f.maybe(1000) });
    const v = await getViewer();
    await limit(`ask:${v.visitorId}`, 10, 86_400);
    await limit(`ask:${await clientIp()}`, 300, 86_400);
    await requestManualQuote(v, i.quoteId, { email: v.user?.email, note: i.note ?? "" });
    await track(v.visitorId, "quote_manual", journeyOf(await getQuote(v, i.quoteId)), i.quoteId);
    refresh();
  });
}

/** Somebody without an account would like an email when a maker answers. */
export async function tellMePrice(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { quoteId: f.id(), email: f.email() });
    await limit(`tell:${await clientIp()}`, 200, 3600);
    await limit(`tell:${i.quoteId}`, 5, 86_400);
    await writeAboutPrice(await getViewer(), i.quoteId, i.email);
  });
}

export async function takeHandQuote(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { quoteId: f.id(), manualId: f.id() });
    await chooseManualQuote(await getViewer(), i.quoteId, i.manualId);
    refresh();
  });
}

/** Opens the payment page for exactly the total shown. If the total has moved, it says so and charges nothing. */
export async function pay(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const ships = form.get("ships") === "1";
    const i = read(form, {
      quoteIds: f.ids(), name: f.name("your name", 80, 2), email: f.email(), remind: f.tick(), agreed: z.coerce.number().int().positive(),
      ...(ships && { line1: f.text("your street address", 120, 4), line2: f.maybe(120), place: f.text("your suburb", 80, 2) }),
    }) as { quoteIds: string[]; name: string; email: string; remind: boolean; agreed: number; line1?: string; line2?: string | null; place?: string };
    const v = await getViewer();
    await limit(`pay:${v.visitorId ?? v.userId}`, 40, 3600);
    const from = await clientIp();
    await limit(`pay:${from}`, 100, 3600);
    await askForPlaces(from, i.quoteIds);
    let shipTo = null;
    if (ships) {
      const p = await placeFrom(i.place!);
      await setPlace(p);
      shipTo = { name: i.name, line1: i.line1!, line2: i.line2 ?? null, suburb: p.suburb, state: p.state, postcode: p.postcode };
    }
    const { url } = await checkoutQuotes(v, { quoteIds: i.quoteIds, contact: { name: i.name, email: i.email, remind: i.remind }, shipTo, agreedTotalCents: i.agreed });
    const q = await getQuote(v, i.quoteIds[0]);
    await track(v.visitorId, "checkout_start", journeyOf(q), q.id);
    redirect(url);
  });
}

export async function toggleSave(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { kind: f.pick(["design", "designer", "printer"]), id: f.id(), on: f.tick() });
    const v = await getViewer();
    await limit(`save:${v.userId ?? v.visitorId}`, 300, 3600);
    await limit(`save:${await clientIp()}`, 3000, 3600);
    await setSaved(v, { kind: i.kind, id: i.id }, i.on);
    refresh();
    return i.on ? "Saved" : "Removed";
  });
}
