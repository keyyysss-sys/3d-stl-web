import { and, eq, ne } from "drizzle-orm";
import { syncSource } from "../catalogue/sync";
import { db, schema } from "../db";
import { deliverEmail } from "../email/outbox";
import { analyseFile } from "../mesh/service";
import { checkWaitlist, expireOffer, offerOrder } from "../orders/assign";
import { watchBalance } from "../payments/balance";
import { autoComplete, refundStopped, runRefund, runTransfer } from "../payments/service";
import { messageStuck, processStripeEvent } from "../payments/webhooks";
import { checkAsking, keepAsking } from "../quotes/manual";
import { refreshWaitingQuotes } from "../quotes/service";
import { forgetUnused } from "../retention";
import { giveUpOnSlice, runSlice } from "../slicing/service";
import { spend } from "../limits";
import { POLICY } from "../../config";
import { storage } from "../storage";
import { NotYet, othersWait, type Job, type JobKind, type JobPayloads } from "./queue";

type Handler<K extends JobKind> = { run: (p: JobPayloads[K]) => Promise<unknown>; /** Runs once when retries are used up. */ dead?: (p: JobPayloads[K], error: string) => Promise<void> };

async function quotesAfterSlice(sliceId: string, from?: string) {
  const [s] = await db.select({ mesh: schema.slices.meshSha256 }).from(schema.slices).where(eq(schema.slices.id, sliceId));
  if (s) await refreshWaitingQuotes({ meshSha256: s.mesh }, from);
}

/**
 * A file can be made to take as long as we allow, and one part can be asked for in hundreds of ways. Whoever has had their share of the
 * hour lets everybody else go first, and gets theirs when nobody is waiting.
 */
async function inTurn(from: string | undefined, work: () => Promise<void>): Promise<void> {
  const key = `worker:${from}`, started = Date.now();
  if (from && (await spend(key, 0, 3600)) > POLICY.workerSecondsAnHour && (await othersWait(from))) throw new NotYet("Whoever sent this has had their share of the hour, and others are waiting", 30);
  try {
    await work();
  } finally {
    if (from) await spend(key, Math.round((Date.now() - started) / 1000), 3600);
  }
}

export const HANDLERS: { [K in JobKind]: Handler<K> } = {
  "model.analyse": {
    run: async ({ fileId, from }) => {
      await inTurn(from, () => analyseFile(fileId));
      await refreshWaitingQuotes({ fileId }, from);
    },
    dead: async ({ fileId }) => {
      // A later step may be what failed. A file we did read stays read.
      await db.update(schema.modelAnalyses).set({ status: "failed", error: "We could not read this file. A maker can look at it and quote by hand." }).where(and(eq(schema.modelAnalyses.fileId, fileId), ne(schema.modelAnalyses.status, "ready")));
      await refreshWaitingQuotes({ fileId });
    },
  },
  "slice.run": {
    run: async ({ sliceId, from }) => {
      await inTurn(from, () => runSlice(sliceId));
      await quotesAfterSlice(sliceId, from);
    },
    dead: async ({ sliceId, from }, error) => {
      await giveUpOnSlice(sliceId, error);
      await quotesAfterSlice(sliceId, from);
    },
  },
  "order.offer": { run: ({ orderId }) => offerOrder(orderId) },
  "order.offer-expired": { run: ({ assignmentId }) => expireOffer(assignmentId) },
  "order.auto-complete": { run: ({ orderId }) => autoComplete(orderId) },
  "email.send": { run: ({ emailId }) => deliverEmail(emailId), dead: async ({ emailId }) => { await db.update(schema.emails).set({ status: "failed" }).where(eq(schema.emails.id, emailId)); } },
  "payment.transfer": { run: ({ orderId }) => runTransfer(orderId) },
  "payment.refund": {
    run: ({ refundId }) => runRefund(refundId),
    dead: ({ refundId }, error) => refundStopped(refundId, error),
  },
  "payment.balance": { run: () => watchBalance() },
  "webhook.process": { run: ({ eventId }) => processStripeEvent(eventId), dead: ({ eventId }, error) => messageStuck(eventId, error) },
  "design.sync": { run: ({ sourceId }) => syncSource(sourceId) },
  "waitlist.check": { run: async () => { await checkWaitlist(); await checkAsking(); } },
  "quote.ask": { run: ({ quoteId }) => keepAsking(quoteId) },
  "data.tidy": { run: () => forgetUnused() },
  "storage.remove": { run: ({ key }) => storage().remove(key) },
};

export async function runJob(job: Job): Promise<void> {
  const h = HANDLERS[job.kind as JobKind] as Handler<JobKind> | undefined;
  if (!h) throw new Error(`Unknown job ${job.kind}`);
  await h.run(job.payload as never);
}
export async function buryJob(job: Job, error: string): Promise<void> {
  await (HANDLERS[job.kind as JobKind] as Handler<JobKind> | undefined)?.dead?.(job.payload as never, error);
}
