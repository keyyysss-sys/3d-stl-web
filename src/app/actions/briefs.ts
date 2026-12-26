"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { attempt, f, read, type State } from "@/server/action";
import { clientIp, getViewer } from "@/server/auth/viewer";
import { Refused } from "@/server/errors";
import { limit } from "@/server/limits";
import { acceptProposal, approveDesign, askForChanges, closeRequest, copyRequest, createRequest, inviteDesigners } from "@/server/requests/service";
import { track } from "@/server/track";

export async function sendBrief(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const v = await getViewer();
    const i = read(form, {
      kind: f.pick(["design", "modify", "repair", "reverse_engineer"]), specialisationId: f.choice("the kind of work"), title: f.text("a short title", 90, 4), description: f.text("a description", 6000, 20), name: f.text("your name", 80, 2), email: f.email(),
      whatBroke: f.maybe(2000), productModel: f.maybe(160), measurements: f.maybe(1000), budgetCents: f.maybeDollars("a budget", 100_000), urgency: f.pick(["flexible", "month", "week", "urgent"], "Choose when you need it."), fileIds: f.ids(), designerIds: f.ids(),
    });
    await limit(`brief:${await clientIp()}`, 12, 86_400);
    const r = await createRequest(v, i);
    await track(v.visitorId, "brief_sent", "brief");
    redirect(`/requests/${r.code}${i.designerIds.length ? "" : "?choose=1"}`);
  });
}

export async function invite(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { code: f.text("brief", 20), designerIds: f.ids() });
    if (!i.designerIds.length) throw new Refused("Tick at least one designer.");
    await inviteDesigners(await getViewer(), i.code, i.designerIds);
    redirect(`/requests/${i.code}`);
  });
}

export async function hire(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    const i = read(form, { code: f.text("brief", 20), proposalId: f.id() });
    const v = await getViewer();
    const { url } = await acceptProposal(v, i.code, i.proposalId);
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
    const r = await copyRequest(await getViewer(), read(form, { code: f.text("brief", 20) }).code);
    redirect(`/requests/${r.code}?choose=1`);
  });
}

export async function closeBrief(_: State, form: FormData): Promise<State> {
  return attempt(async () => {
    await closeRequest(await getViewer(), read(form, { code: f.text("brief", 20) }).code);
    refresh();
  });
}
