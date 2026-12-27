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
import { NotYet, type Job, type JobKind, type JobPayloads } from "./queue";

type Handler<K extends JobKind> = { run: (p: JobPayloads[K]) => Promise<unknown>; /** Runs once when retries are used up. */ dead?: (p: JobPayloads[K], error: string) => Promise<void> };

async function quotesAfterSlice(sliceId: string) {
  const [s] = await db.select({ mesh: schema.slices.meshSha256 }).from(schema.slices).where(eq(schema.slices.id, sliceId));
  if (s) await refreshWaitingQuotes({ meshSha256: s.mesh });
}

export const HANDLERS: { [K in JobKind]: Handler<K> } = {
  "model.analyse": {
    run: async ({ fileId, from }) => {
      const key = `analyse:${from}`, started = Date.now();
      // A file can be made to take as long as we allow. Whoever sends many of those waits, and everybody else's go first.
      if (from && (await spend(key, 0, 3600)) > POLICY.readingSecondsAnHour) throw new NotYet("Files from this address have already had their share of this hour", 600);
      try {
        await analyseFile(fileId);
      } finally {
        if (from) await spend(key, Math.round((Date.now() - started) / 1000), 3600);
      }
      await refreshWaitingQuotes({ fileId });
    },
    dead: async ({ fileId }) => {
      // A later step may be what failed. A file we did read stays read.
      await db.update(schema.modelAnalyses).set({ status: "failed", error: "We could not read this file. A maker can look at it and quote by hand." }).where(and(eq(schema.modelAnalyses.fileId, fileId), ne(schema.modelAnalyses.status, "ready")));
      await refreshWaitingQuotes({ fileId });
    },
  },
  "slice.run": {
    run: async ({ sliceId }) => {
      await runSlice(sliceId);
      await quotesAfterSlice(sliceId);
    },
    dead: async ({ sliceId }, error) => {
      await giveUpOnSlice(sliceId, error);
      await quotesAfterSlice(sliceId);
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
