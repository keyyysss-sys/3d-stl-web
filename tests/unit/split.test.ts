import { describe, expect, it } from "vitest";
import { canPartRefund, split } from "@/server/payments/split";

const order = { totalCents: 2493, platformFeeCents: 151 };

describe("splitting an order's money", () => {
  it("leaves nothing unaccounted for, whatever has been refunded", () => {
    for (let back = 0; back <= order.totalCents; back++) {
      const s = split(order, back);
      expect(s.providerCents + s.commissionCents).toBe(order.totalCents - back);
      expect(Math.min(s.providerCents, s.commissionCents)).toBeGreaterThanOrEqual(0);
    }
  });

  it("takes a refund from both sides in proportion", () => {
    expect(split(order, 0)).toEqual({ leftCents: 2493, providerCents: 2342, commissionCents: 151 });
    expect(split(order, 500)).toEqual({ leftCents: 1993, providerCents: 1872, commissionCents: 121 });
  });

  it("shows nothing to earn once an order is cancelled or refunded, even before the money has moved", () => {
    expect(split({ ...order, status: "cancelled" }, 0)).toEqual({ leftCents: 0, providerCents: 0, commissionCents: 0 });
    expect(split({ ...order, status: "refunded" }, 0).providerCents).toBe(0);
  });

  it("only allows part refunds once a print can no longer move to another maker", () => {
    expect(["finding_maker", "accepted", "printing", "waitlisted"].some((status) => canPartRefund({ kind: "print", status }))).toBe(false);
    expect(["ready", "dispatched", "delivered", "completed"].every((status) => canPartRefund({ kind: "print", status }))).toBe(true);
    expect(canPartRefund({ kind: "design", status: "in_progress" })).toBe(true);
  });
});
