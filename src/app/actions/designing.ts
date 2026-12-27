"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { MAT_IDS } from "@/lib/mats";
import { attempt, f, hobbiesIn, read, type State } from "@/server/action";
import { getViewer, requireUser } from "@/server/auth/viewer";
import { submitDesign, withdrawDesign } from "@/server/catalogue/service";
import { emailLive } from "@/server/email/outbox";
import { Refused } from "@/server/errors";
import { searchPlaces } from "@/server/geo";
import { limit } from "@/server/limits";
import { addPortfolioItem, askSchoolAgain, removePortfolioItem, removeService, saveDesignerProfile, saveService, setDesignerPaused, submitDesigner } from "@/server/people/designers";
import { AT_SCHOOL, confirmSchool, NOT_A_SCHOOL } from "@/server/people/students";
import { declineInvite, deliverDesign, giveUpProject, submitProposal } from "@/server/requests/service";
import { track } from "@/server/track";

const act = (fn: (userId: string, form: FormData) => Promise<string | void>) => async (_: State, form: FormData): Promise<State> =>
  attempt(async () => {
    const said = await fn((await requireUser("/designer")).userId, form);
    refresh();
    return said;
  });

/** The same for what everybody can see. Only this empties the lists that visitors share, so a busy day of accepting and posting does not. */
const show = (fn: Parameters<typeof act>[0]) => act(async (userId, form) => {
  const said = await fn(userId, form);
  updateTag("designers");
  return said;
});

const profile = show(async (userId, form) => {
  const studying = form.get("studying") === "yes";
  const { place, software, link1, link2, link3, bio, course, school, schoolEmail, ...i } = read(form, {
    displayName: f.text("a name people can call you by", 60, 2), into: hobbiesIn(), mat: f.pick(MAT_IDS, "Pick a mat."), company: f.maybe(80), headline: f.text("one line about what you do", 100, 10), bio: f.maybe(2000), yearsExperience: f.whole("how many years", 0, 60), software: f.maybe(200),
    hourlyRateCents: f.maybeDollars("an hourly rate", 1000), minimumProjectCents: f.dollars("your smallest project", 10, 50_000), availability: f.pick(["now", "two_weeks", "booked"]), place: f.text("your suburb", 80, 2),
    link1: f.maybe(300), link2: f.maybe(300), link3: f.maybe(300), specialisationIds: f.list(12).min(1, "Choose at least one kind of work."),
    course: studying ? f.text("what you are studying", 80, 3) : f.maybe(80), school: studying ? f.text("where you study", 80, 2) : f.maybe(80), schoolEmail: studying ? f.email().refine((v) => AT_SCHOOL.test(v), NOT_A_SCHOOL) : f.maybe(254),
  });
  const [p] = await searchPlaces(place, 1);
  if (!p) throw new Refused("We could not find that suburb. Choose one from the list as you type.");
  await saveDesignerProfile(userId, { ...i, bio: bio ?? "", software: (software ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12), suburb: p.suburb, state: p.state, postcode: p.postcode, links: [link1, link2, link3].filter((l) => !!l).map((url) => ({ label: "", url: url! })), study: studying ? { course: course!, school: school!, email: schoolEmail! } : null });
  return "Saved.";
});
export async function saveProfile(s: State, form: FormData) {
  const r = await profile(s, form);
  if (!r.error && form.get("setup")) redirect("/offer-design/start");
  return r;
}

const school = act(async (userId) => {
  await askSchoolAgain(userId);
  return emailLive() ? "Sent. It can take a minute to arrive." : "Written, but this test site does not send email.";
});
export async function askSchool(s: State, form: FormData) { return school(s, form); }

/** The link proves who they are, so they do not have to be signed in where they read their school email. */
export async function confirmStudent(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    await confirmSchool(read(form, { token: f.text("the link", 200) }).token);
    updateTag("designers");
    refresh();
  });
}

const service = show(async (userId, form) => {
  const { id, priceCents, ...i } = read(form, { id: f.maybeId(), title: f.text("a title", 80, 5), description: f.text("a description", 600, 15), pricing: f.pick(["fixed", "hourly"]), priceCents: f.dollars("a price", 10, 50_000), deliveryDays: f.whole("how many days", 1, 180) });
  await saveService(userId, id, { ...i, priceCents });
  return "Service saved.";
});
const dropService = show(async (userId, form) => { await removeService(userId, read(form, { id: f.id() }).id); });
const work = show(async (userId, form) => {
  const i = read(form, { title: f.text("a title", 80, 3), description: f.maybe(400), imageFileId: f.maybeId(), externalUrl: f.maybe(300) });
  await addPortfolioItem(userId, { ...i, description: i.description ?? "" });
  return "Added to your portfolio.";
});
const dropWork = show(async (userId, form) => { await removePortfolioItem(userId, read(form, { id: f.id() }).id); });
const submit = act(async (userId) => {
  const v = await getViewer();
  // Everything about a job goes to this address, so it has to be one they can read.
  if (!v.user?.emailVerified) throw new Refused("Confirm your email address first. Open the link we emailed you, then come back and press this again.");
  await submitDesigner(userId);
  await track(v.visitorId, "sell_submitted", "offer");
  return "Sent. We look at every new designer by hand, and will email you when you are live.";
});
const pause = show(async (userId, form) => {
  const paused = form.get("paused") === "1";
  await setDesignerPaused(userId, paused);
  return paused ? "You are paused. Your profile is hidden and no new briefs will arrive." : "You are taking briefs again.";
});
const propose = act(async (userId, form) => {
  const { code, ...i } = read(form, { code: f.text("brief", 20), priceCents: f.dollars("a price", 10, 50_000), deliveryDays: f.whole("how many days", 1, 365), revisions: f.whole("how many rounds of changes", 0, 20), scope: f.text("what is included", 4000, 30) });
  await submitProposal(userId, code, i);
  return "Quote sent. We will tell you as soon as they decide.";
});
const pass = act(async (userId, form) => { await declineInvite(userId, read(form, { code: f.text("brief", 20) }).code, form.get("undo") === "1"); });
const deliver = act(async (userId, form) => {
  const i = read(form, { code: f.text("project", 20), fileIds: f.ids(), note: f.maybe(2000) });
  await deliverDesign(userId, i.code, { fileIds: i.fileIds, note: i.note ?? "" });
  return "Sent. The customer has been told it is ready to check.";
});

const giveUp = act(async (userId, form) => {
  const i = read(form, { code: f.text("project", 20), reason: f.text("what happened", 600, 10) });
  await giveUpProject(userId, i.code, i.reason);
});

export async function addService(s: State, form: FormData) { return service(s, form); }
export async function deleteService(s: State, form: FormData) { return dropService(s, form); }
export async function addWork(s: State, form: FormData) { return work(s, form); }
export async function deleteWork(s: State, form: FormData) { return dropWork(s, form); }
export async function submitForReview(s: State, form: FormData) { return submit(s, form); }
export async function pauseDesigner(s: State, form: FormData) { return pause(s, form); }
export async function sendProposal(s: State, form: FormData) { return propose(s, form); }
export async function passOnBrief(s: State, form: FormData) { return pass(s, form); }
export async function deliverFiles(s: State, form: FormData) { return deliver(s, form); }
export async function handBack(s: State, form: FormData) { return giveUp(s, form); }

/** Creators list their own designs. Staff look at each one before it is public. */
export async function listDesign(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const v = await requireUser("/sell-designs");
    await limit(`list:${v.userId}`, 20, 86_400);
    const { confirmsRights, sourceUrl, ...i } = read(form, {
      title: f.text("a title", 80, 4), summary: f.text("one line about it", 160, 15), description: f.maybe(4000), categoryId: f.choice("a category"), licenceId: f.choice("a licence"), creatorName: f.text("the name to credit", 80, 2), into: hobbiesIn(),
      sourceUrl: f.maybe(300), modelFileId: f.id("Add the 3D file people will print."), imageFileId: f.id("Add a photo or render of the design."), confirmsRights: f.agreed("Tick this to confirm it is yours to list."),
    });
    await submitDesign({ id: v.userId }, await getViewer(), { ...i, description: i.description ?? "", sourceUrl, confirmsRights });
    redirect("/account/designs?sent=1");
  });
}

/** The creator's own decision, so it needs nobody's approval. Orders already placed go ahead. */
export async function takeDownDesign(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const v = await requireUser("/account/designs");
    await withdrawDesign(v.userId, read(form, { id: f.id() }).id);
    updateTag("designs");
    refresh();
  });
}
