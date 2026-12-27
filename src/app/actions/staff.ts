"use server";

import { refresh, updateTag } from "next/cache";
import { attempt, f, read, type State } from "@/server/action";
import { requireStaff } from "@/server/auth/viewer";
import * as admin from "@/server/admin/service";

/** The services check the role again and write every change to the audit log. */
const act = (fn: (s: admin.Staff, form: FormData) => Promise<string | void>) => async (_: State, form: FormData): Promise<State> =>
  attempt(async () => {
    const { user } = await requireStaff();
    const said = await fn({ id: user.id, role: user.role }, form);
    refresh();
    return said ?? "Done.";
  });
/** The same for what everybody can see. Only this empties the lists that visitors share, so a day of refunds and notes does not. */
const show = (fn: Parameters<typeof act>[0]) => act(async (s, form) => {
  const said = await fn(s, form);
  for (const t of ["designs", "makers", "designers"]) updateTag(t);
  return said;
});
const id = (form: FormData) => read(form, { id: f.id() }).id;
const decision = (form: FormData) => ({ approve: form.get("decision") === "approve", note: read(form, { note: f.maybe(1000) }).note ?? "" });

const run = {
  provider: show(async (s, form) => admin.reviewProvider(s, read(form, { kind: f.pick(["maker", "designer"]) }).kind, id(form), decision(form))),
  printer: show(async (s, form) => admin.reviewPrinter(s, id(form), decision(form))),
  design: show(async (s, form) => admin.reviewDesign(s, id(form), decision(form))),
  suspend: show(async (s, form) => { const i = read(form, { kind: f.pick(["maker", "designer"]), note: f.text("a reason", 500, 5) }); await admin.setSuspended(s, i.kind, id(form), form.get("suspended") === "1", i.note); }),
  resize: show(async (s, form) => { await admin.resizeDesign(s, id(form), read(form, { longest: f.whole("a length", 10, 250) }).longest); return "Making a copy at that size. It shows here once it has been measured."; }),
  feature: show(async (s, form) => admin.featureDesign(s, id(form), form.get("rank") ? read(form, { rank: f.whole("a position", 1, 99) }).rank : null)),
  review: show(async (s, form) => admin.moderateReview(s, id(form), form.get("hide") === "1", read(form, { note: f.maybe(500) }).note ?? "")),
  report: act(async (s, form) => admin.closeReport(s, id(form), form.get("actioned") === "1")),
  answerRefund: act(async (s, form) => admin.answerRefund(s, id(form), { approve: form.get("decision") === "approve", amountCents: form.get("decision") === "approve" ? read(form, { amount: f.dollars("an amount", 0.01, 100_000) }).amount : 0, note: read(form, { note: f.text("a note for the customer", 1000, 5) }).note })),
  refund: act(async (s, form) => { const i = read(form, { amount: f.dollars("an amount", 0.01, 100_000), note: f.text("a reason", 1000, 5), again: f.tick() }); await admin.refundOrder(s, id(form), i.amount, i.note, i.again); }),
  byHand: act(async (s, form) => admin.refundedByHand(s, id(form), read(form, { note: f.text("how they got the money", 500, 5) }).note)),
  resend: act(async (s, form) => { await admin.resendRefund(s, id(form)); return "Sending it again."; }),
  payAgain: act(async (s, form) => { await admin.payAgain(s, id(form)); return "Trying now."; }),
  lookAgain: act(async (s, form) => admin.lookAgain(s, id(form))),
  finish: act(async (s, form) => admin.finishForThem(s, id(form), read(form, { note: f.text("a reason", 500, 5) }).note)),
  dispute: act(async (s, form) => admin.decideDispute(s, id(form), form.get("pay") === "1", read(form, { note: f.text("a reason", 500, 5) }).note)),
  note: act(async (s, form) => admin.addOrderNote(s, id(form), read(form, { note: f.text("a note", 1000, 3) }).note, form.get("visible") === "on")),
  source: show(async (s, form) => admin.setSource(s, read(form, { source: f.text("a source", 40) }).source, form.get("enabled") === "1")),
  sync: act(async (s, form) => { await admin.syncNow(s, read(form, { source: f.text("a source", 40) }).source); return "Sync queued."; }),
  role: act(async (s, form) => admin.setRole(s, id(form), read(form, { role: f.pick(["member", "support", "admin"]) }).role)),
  email: act(async (s, form) => { await admin.sendHeldEmail(s, id(form)); return "Queued to send."; }),
  job: act(async (s, form) => { await admin.retryJob(s, id(form)); return "Queued to run again."; }),
};

export async function decideProvider(s: State, form: FormData) { return run.provider(s, form); }
export async function decidePrinter(s: State, form: FormData) { return run.printer(s, form); }
export async function decideDesign(s: State, form: FormData) { return run.design(s, form); }
export async function suspend(s: State, form: FormData) { return run.suspend(s, form); }
export async function resizeDesign(s: State, form: FormData) { return run.resize(s, form); }
export async function feature(s: State, form: FormData) { return run.feature(s, form); }
export async function moderate(s: State, form: FormData) { return run.review(s, form); }
export async function closeReport(s: State, form: FormData) { return run.report(s, form); }
export async function decideRefund(s: State, form: FormData) { return run.answerRefund(s, form); }
export async function refund(s: State, form: FormData) { return run.refund(s, form); }
export async function refundedByHand(s: State, form: FormData) { return run.byHand(s, form); }
export async function resendRefund(s: State, form: FormData) { return run.resend(s, form); }
export async function payAgain(s: State, form: FormData) { return run.payAgain(s, form); }
export async function finishOrder(s: State, form: FormData) { return run.finish(s, form); }
export async function decideDispute(s: State, form: FormData) { return run.dispute(s, form); }
export async function lookAgain(s: State, form: FormData) { return run.lookAgain(s, form); }
export async function addNote(s: State, form: FormData) { return run.note(s, form); }
export async function switchSource(s: State, form: FormData) { return run.source(s, form); }
export async function syncSource(s: State, form: FormData) { return run.sync(s, form); }
export async function changeRole(s: State, form: FormData) { return run.role(s, form); }
export async function sendEmailNow(s: State, form: FormData) { return run.email(s, form); }
export async function retryJob(s: State, form: FormData) { return run.job(s, form); }
