import { cx } from "@/lib/cx";
import { money } from "@/lib/format";
import type { schema } from "@/server/db";

type Refund = { id: string; status: (typeof schema.refundStatus.enumValues)[number]; amountCents: number; note: string | null };

const SAY: Record<Refund["status"], (amount: string) => string> = {
  requested: () => "Your problem report is with our team.",
  declined: () => "Your refund request was not approved.",
  approved: (x) => `Refund of ${x} on its way. Banks usually take 5 to 10 days.`,
  processing: (x) => `Refund of ${x} on its way. Banks usually take 5 to 10 days.`,
  succeeded: (x) => `Refunded ${x}.`,
  failed: (x) => `We still owe you ${x}. The refund did not go through, and our team has been told.`,
};

/** Where each refund is up to, in the customer's words. */
export function RefundLines({ refunds }: { refunds: Refund[] }) {
  return refunds.map((r) => <p key={r.id} className={cx("mt-3 border-l-[6px] px-4 py-2.5 text-sm", r.status === "failed" ? "border-stop bg-stop-pale" : "border-ink bg-road")}>{SAY[r.status](money(r.amountCents))}{r.note && ` ${r.note}`}</p>);
}
