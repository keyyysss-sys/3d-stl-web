import { describe, expect, it } from "vitest";
import { canMove, CUSTOMER_CAN_CANCEL, type Actor, type OrderStatus } from "@/server/orders/state";

const actors: Actor[] = ["customer", "maker", "designer", "staff", "system"];

describe("order states", () => {
  it("only lets the payment system mark an order as paid", () => {
    for (const a of actors.filter((x) => x !== "system")) expect(canMove("print", "awaiting_payment", "finding_maker", a)).toBe(false);
  });

  it("never lets a maker or designer refund, or finish an order for the customer", () => {
    for (const from of ["finding_maker", "accepted", "printing", "ready", "dispatched", "delivered", "completed"] as OrderStatus[]) {
      expect(canMove("print", from, "refunded", "maker")).toBe(false);
      expect(canMove("print", from, "completed", "maker")).toBe(false);
      expect(canMove("design", from, "completed", "designer")).toBe(false);
    }
  });

  it("lets a customer cancel until printing starts and not after", () => {
    for (const s of CUSTOMER_CAN_CANCEL) expect(canMove("print", s, "cancelled", "customer")).toBe(true);
    for (const s of ["printing", "ready", "dispatched", "delivered", "completed"] as OrderStatus[]) expect(canMove("print", s, "cancelled", "customer")).toBe(false);
  });

  it("sends a customer who has paid for a design to staff, and lets the designer hand it back until files are delivered", () => {
    for (const s of ["in_progress", "delivered", "completed"] as OrderStatus[]) expect(canMove("design", s, "cancelled", "customer")).toBe(false);
    expect(canMove("design", "in_progress", "cancelled", "designer")).toBe(true);
    expect(canMove("design", "delivered", "cancelled", "designer")).toBe(false);
  });

  it("treats refunded as final", () => {
    for (const a of actors) for (const to of ["finding_maker", "completed", "accepted"] as OrderStatus[]) expect(canMove("print", "refunded", to, a)).toBe(false);
  });
});
