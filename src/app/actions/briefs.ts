"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { attempt, f, read, type State } from "@/server/action";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { Refused } from "@/server/errors";
import { limit } from "@/server/limits";
import { acceptProposal, approveDesign, askForChanges, closeRequest, copyRequest, createRequest, inviteDesigners, writeAbout } from "@/server/requests/service";
import { track } from "@/server/track";

export async function sendBrief(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const v = await getViewer();
    const { again, ...i } = read(form, {
      again: f.tick(), kind: f.pick(["design", "modify", "repair", "reverse_engineer"]), specialisationId: f.choice("the kind of work"), title: f.text("a short title", 90, 4), description: f.text("a description", 6000, 20), name: f.text("your first name", 80),
      whatBroke: f.maybe(2000), productModel: f.maybe(160), measurements: f.maybe(1000), budgetCents: f.maybeDollars("a budget", 100_000), urgency: f.pick(["flexible", "month", "week", "urgent"], "Choose when you need it."), fileIds: f.ids(), designerIds: f.ids(),
    });
    await limit(`brief:${v.visitorId ?? v.userId}`, 12, 86_400);
    await limit(`brief:${await clientIp()}`, 200, 86_400);
    const r = await createRequest(v, { ...i, email: v.user?.email }, again);
    await track(v.visitorId, "brief_sent", "brief");
    refresh(); // The top of the page says where to find it again.
    redirect(`/requests/${r.code}${i.designerIds.length ? "" : "?choose=1"}`);
  });
}

export async function invite(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { code: f.text("brief", 20), designerIds: f.ids() });
    if (!i.designerIds.length) throw new Refused("Tick at least one designer.");
    const v = await getViewer();
    await limit(`invite:${v.visitorId ?? v.userId}`, 60, 86_400);
    await inviteDesigners(v, i.code, i.designerIds);
    redirect(`/requests/${i.code}`);
  });
}

/** Somebody without an account would like an email when a designer answers. */
export async function tellMe(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { code: f.text("brief", 20), email: f.email() });
    await limit(`tell:${await clientIp()}`, 200, 3600);
    await limit(`tell:${i.code}`, 5, 86_400);
    await writeAbout(await getViewer(), i.code, i.email);
    refresh();
  });
}

export async function hire(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { code: f.text("brief", 20), proposalId: f.id(), ...(form.has("email") && { email: f.email() }) }) as { code: string; proposalId: string; email?: string };
    const v = await getViewer();
    await limit(`pay:${v.visitorId ?? v.userId}`, 40, 3600);
    await limit(`pay:${await clientIp()}`, 100, 3600);
    const { url } = await acceptProposal(v, i.code, i.proposalId, i.email);
    await track(v.visitorId, "proposal_accepted", "brief");
    redirect(url);
  });
}

export async function requestChanges(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { orderCode: f.text("project", 20), note: f.text("what needs to change", 3000, 10) });
    await askForChanges(await getViewer(), i.orderCode, i.note);
    refresh();
    return "Sent. Your designer has your notes.";
  });
}

export async function approve(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { orderCode: f.text("project", 20), fileId: f.id("Choose which file to approve.") });
    await approveDesign(await getViewer(), i.orderCode, i.fileId);
    refresh();
  });
}

/** The last project ended without a design. Same brief, new choice of designers. */
export async function askSomeoneElse(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const v = await getViewer();
    await limit(`brief:${v.visitorId ?? v.userId}`, 12, 86_400);
    await limit(`brief:${await clientIp()}`, 200, 86_400);
    const r = await copyRequest(v, read(form, { code: f.text("brief", 20) }).code);
    redirect(`/requests/${r.code}?choose=1`);
  });
}

export async function closeBrief(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    await closeRequest(await getViewer(), read(form, { code: f.text("brief", 20) }).code);
    refresh();
  });
}
