import { describe, expect, it } from "vitest";
import { assertMove, canMove, CUSTOMER_CAN_CANCEL, NotAllowed, type Actor, type OrderStatus } from "@/server/orders/state";

const actors: Actor[] = ["customer", "maker", "designer", "staff", "system"];

describe("order states", () => {
  it("walks a print order from payment to finished", () => {
    const path: [OrderStatus, OrderStatus, Actor][] = [
      ["awaiting_payment", "finding_maker", "system"], ["finding_maker", "accepted", "maker"], ["accepted", "printing", "maker"],
      ["printing", "dispatched", "maker"], ["dispatched", "delivered", "customer"], ["delivered", "completed", "system"],
    ];
    for (const [a, b, who] of path) expect(() => assertMove("print", a, b, who)).not.toThrow();
  });

  it("walks a design order, including a round of changes", () => {
    const path: [OrderStatus, OrderStatus, Actor][] = [
      ["awaiting_payment", "in_progress", "system"], ["in_progress", "delivered", "designer"], ["delivered", "in_progress", "customer"],
      ["in_progress", "delivered", "designer"], ["delivered", "completed", "customer"],
    ];
    for (const [a, b, who] of path) expect(() => assertMove("design", a, b, who)).not.toThrow();
  });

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

  it("says who tried what when it refuses", () => expect(() => assertMove("print", "dispatched", "printing", "maker")).toThrow(NotAllowed));
});
