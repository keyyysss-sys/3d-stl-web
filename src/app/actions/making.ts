"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { MAT_IDS } from "@/lib/mats";
import { attempt, f, hobbiesIn, read, type State } from "@/server/action";
import { getViewer, requireUser } from "@/server/auth/viewer";
import { Refused } from "@/server/errors";
import { searchPlaces } from "@/server/geo";
import { limit } from "@/server/limits";
import { CARRIERS, DECLINE_REASONS } from "@/config";
import { acceptOrder, declineOrder, giveUpOrder, markHandedOver, markPosted, markReady, startPrinting } from "@/server/orders/maker";
import { saveMakerProfile, savePrinter, saveShippingRates, setMakerPaused, setPrinterStatus, submitMaker } from "@/server/people/makers";
import { startPayoutSetup } from "@/server/payments/service";
import { answerManualQuote } from "@/server/quotes/manual";
import { track } from "@/server/track";

/** Every action here runs as the signed-in maker. The services check they own what they touch. */
const act = (fn: (userId: string, form: FormData) => Promise<string | void>) => async (_: State, form: FormData): Promise<State> =>
  attempt(async () => {
    const said = await fn((await requireUser("/maker")).userId, form);
    refresh();
    return said;
  });
/** The same for what everybody can see. Only this empties the lists that visitors share, so a busy day of accepting and posting does not. */
const show = (fn: Parameters<typeof act>[0]) => act(async (userId, form) => {
  const said = await fn(userId, form);
  updateTag("makers");
  return said;
});

const count = (n: number) => (n ? ` ${n} ${n === 1 ? "job" : "jobs"} you had not accepted ${n === 1 ? "has" : "have"} gone to other makers.` : "");
const orderId = (form: FormData) => read(form, { orderId: f.id() }).orderId;

/** What the device said, null to go back to the suburb, or undefined when it was not touched. */
const spotOf = (s: string | null) => {
  if (!s) return undefined;
  const [lat, lng] = s.split(",").map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

const profile = show(async (userId, form) => {
  const { place, spot, workdays, abn, ...i } = read(form, {
    displayName: f.text("a name people can call you by", 60, 2), into: hobbiesIn(), mat: f.pick(MAT_IDS, "Pick a mat."), bio: f.text("a short description", 1200, 20), addressLine1: f.text("your street address", 120, 4), place: f.text("your suburb", 80, 2), spot: f.maybe(40),
    dailyPrintHours: f.whole("hours", 1, 24), maxOpenJobs: f.whole("a number of jobs", 1, 100), handlingDays: f.whole("how many days", 0, 14), cutoffHour: f.whole("an hour", 0, 23), workdays: z.array(z.coerce.number().int().min(0).max(6)),
    offersShipping: f.tick(), offersCollection: f.tick(), collectionNotes: f.maybe(500), abn: f.maybe(20), gstRegistered: f.tick(),
  });
  const [p] = await searchPlaces(place, 1);
  if (!p) throw new Refused("We could not find that suburb. Choose one from the list as you type.");
  await saveMakerProfile(userId, { ...i, workdays: workdays.sort(), collectionNotes: i.collectionNotes ?? "", abn: abn?.replace(/\s/g, "") ?? null, suburb: p.suburb, state: p.state, postcode: p.postcode }, spotOf(spot));
  return "Saved.";
});
export async function saveProfile(s: State, form: FormData) {
  const r = await profile(s, form);
  if (!r.error && form.get("setup")) redirect("/sell/start");
  return r;
}

const Stock = z.array(z.object({ materialId: z.string().max(20), pricePerKgCents: z.number().int().min(500, "Set a price per kilogram of at least $5.").max(100_000), inStock: z.boolean(), colours: z.array(z.object({ name: z.string().trim().min(1, "Name each colour.").max(30), hex: z.string().regex(/^#[0-9a-f]{6}$/i) })).max(24) })).max(12);
const printer = show(async (userId, form) => {
  const { printerId, limitations, materials, ...i } = read(form, {
    printerId: f.maybeId(), modelId: f.text("a printer model", 60), nickname: f.text("a name for this printer", 40), nozzleHardened: f.tick(), hasEnclosure: f.tick(), hasFiltration: f.tick(), limitations: f.maybe(500),
    hourlyRateCents: f.dollars("a rate per print hour", 0.5, 100), setupFeeCents: f.dollars("a set-up fee", 0, 200), minimumJobCents: f.dollars("a smallest job price", 0, 500), materials: f.json(Stock),
  });
  const { checking } = await savePrinter(userId, printerId, { ...i, limitations: limitations ?? "", materials });
  return printerId ? (checking ? "Saved. We check equipment by hand, so this printer takes no new work until that is done." : "Saved.") : "Printer added. We check each new printer before customers see it.";
});
export async function savePrinterForm(s: State, form: FormData) {
  const r = await printer(s, form);
  if (!r.error && !form.get("printerId")) redirect(form.get("setup") ? "/sell/start?step=printers" : "/maker/printers?added=1");
  return r;
}

const Rates = z.array(z.object({ label: z.string().trim().min(2, "Name each postage option.").max(60), priceCents: z.number().int().min(0).max(50_000), maxGrams: z.number().int().min(50).max(30_000), maxLongestMm: z.number().int().min(50).max(1500), transitDaysMin: z.number().int().min(1).max(30), transitDaysMax: z.number().int().min(1).max(45), sameStateOnly: z.boolean() })).max(8);
const rates = show(async (userId, form) => {
  await saveShippingRates(userId, read(form, { rates: f.json(Rates) }).rates);
  return "Postage saved.";
});
export async function saveRates(s: State, form: FormData) {
  const r = await rates(s, form);
  if (!r.error && form.get("setup")) redirect("/sell/start");
  return r;
}

const submit = act(async (userId) => {
  const v = await getViewer();
  // Everything about a job goes to this address, so it has to be one they can read.
  if (!v.user?.emailVerified) throw new Refused("Confirm your email address first. Open the link we emailed you, then come back and press this again.");
  await submitMaker(userId);
  await track(v.visitorId, "sell_submitted", "sell");
  return "Sent. We check every new maker and printer by hand, and will email you when you are live.";
});
export async function submitForReview(s: State, form: FormData) { return submit(s, form); }

const pause = show(async (userId, form) => {
  const paused = form.get("paused") === "1";
  const { handedBack } = await setMakerPaused(userId, paused);
  return paused ? `You are paused, so no new work will come in.${count(handedBack)}` : "You are taking work again.";
});
export async function pauseMaker(s: State, form: FormData) { return pause(s, form); }

const printerState = show(async (userId, form) => {
  const i = read(form, { printerId: f.id(), status: f.pick(["active", "paused", "retired"]) });
  const { handedBack } = await setPrinterStatus(userId, i.printerId, i.status);
  return i.status === "active" ? "This printer is taking work again." : `${i.status === "paused" ? "Printer paused." : "Printer removed."}${count(handedBack)}`;
});
export async function setPrinter(s: State, form: FormData) { return printerState(s, form); }

const yes = act(async (userId, form) => { await acceptOrder(userId, orderId(form)); });
const no = act(async (userId, form) => { await declineOrder(userId, orderId(form), read(form, { reason: f.pick(DECLINE_REASONS, "Choose a reason.") }).reason); });
const quit = act(async (userId, form) => { await giveUpOrder(userId, orderId(form), read(form, { reason: f.text("a reason", 500, 5) }).reason); });
const begin = act(async (userId, form) => { await startPrinting(userId, orderId(form)); });
const post = act(async (userId, form) => {
  const i = read(form, { carrier: f.pick(CARRIERS, "Choose who is delivering it."), trackingNumber: f.maybe(60) });
  await markPosted(userId, orderId(form), i);
});
const ready = act(async (userId, form) => { await markReady(userId, orderId(form)); });
const handed = act(async (userId, form) => { await markHandedOver(userId, orderId(form)); });

export async function acceptJob(s: State, form: FormData) { return yes(s, form); }
export async function declineJob(s: State, form: FormData) {
  const r = await no(s, form);
  if (!r.error) redirect("/maker?declined=1");
  return r;
}
export async function giveUpJob(s: State, form: FormData) {
  const r = await quit(s, form);
  if (!r.error) redirect("/maker?declined=1");
  return r;
}
export async function startJob(s: State, form: FormData) { return begin(s, form); }
export async function postJob(s: State, form: FormData) { return post(s, form); }
export async function readyJob(s: State, form: FormData) { return ready(s, form); }
export async function handOverJob(s: State, form: FormData) { return handed(s, form); }

const answer = act(async (userId, form) => {
  const { id } = read(form, { id: f.id() });
  if (form.get("decline")) {
    await answerManualQuote(userId, id, null);
    return "Declined.";
  }
  const i = read(form, { itemsCents: f.dollars("a price", 5, 20_000), shippingCents: f.dollars("a postage price", 0, 500), productionDays: f.whole("how many days", 1, 60), note: f.maybe(1000) });
  await answerManualQuote(userId, id, { ...i, note: i.note ?? "" });
  return "Price sent.";
});
export async function answerQuote(s: State, form: FormData) { return answer(s, form); }

const PAYOUT_PAGES = { maker: "/maker/payouts", designer: "/designer/payouts", sell: "/sell/start", offer: "/offer-design/start" };
/** Opens Stripe's own pages for identity and bank details. We never see or store either. */
export async function setUpPayouts(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const page = PAYOUT_PAGES[read(form, { page: f.pick(["maker", "designer", "sell", "offer"]) }).page];
    const { user } = await requireUser(page);
    await limit(`payouts:${user.id}`, 20, 3600);
    redirect(await startPayoutSetup(user, page));
  });
}
