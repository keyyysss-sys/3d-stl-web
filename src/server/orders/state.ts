import type { schema } from "../db";

export type OrderStatus = (typeof schema.orderStatus.enumValues)[number];
export type Actor = (typeof schema.actorType.enumValues)[number];
type Kind = (typeof schema.orderKind.enumValues)[number];

type Rule = Partial<Record<OrderStatus, readonly Actor[]>>;

/** Every allowed move and who may make it. Anything missing here is refused. */
const PRINT: Partial<Record<OrderStatus, Rule>> = {
  awaiting_payment: { finding_maker: ["system"], cancelled: ["system", "customer", "staff"] },
  finding_maker: { accepted: ["maker"], needs_customer: ["system"], waitlisted: ["system"], cancelled: ["customer", "staff"], refunded: ["system", "staff"] },
  needs_customer: { finding_maker: ["customer", "staff"], waitlisted: ["customer", "system"], cancelled: ["customer", "staff"], refunded: ["system", "staff"] },
  waitlisted: { finding_maker: ["system", "customer", "staff"], needs_customer: ["system"], cancelled: ["customer", "staff"], refunded: ["system", "staff"] },
  accepted: { printing: ["maker"], finding_maker: ["maker", "system", "staff"], cancelled: ["customer", "staff"], refunded: ["system", "staff"] },
  printing: { ready: ["maker"], dispatched: ["maker"], finding_maker: ["maker", "staff"], cancelled: ["staff"], refunded: ["system", "staff"] },
  ready: { completed: ["customer", "system", "staff"], delivered: ["maker", "customer", "staff"], refunded: ["system", "staff"] },
  dispatched: { delivered: ["maker", "customer", "system", "staff"], completed: ["customer", "staff"], refunded: ["system", "staff"] },
  delivered: { completed: ["customer", "system", "staff"], refunded: ["system", "staff"] },
  completed: { refunded: ["system", "staff"] },
  cancelled: { refunded: ["system", "staff"] },
};

const DESIGN: Partial<Record<OrderStatus, Rule>> = {
  awaiting_payment: { in_progress: ["system"], cancelled: ["system", "customer", "staff"] },
  // A customer who has paid for a design reports a problem instead, and staff decide.
  in_progress: { delivered: ["designer"], cancelled: ["designer", "staff"], refunded: ["system", "staff"] },
  delivered: { in_progress: ["customer", "staff"], completed: ["customer", "system", "staff"], refunded: ["system", "staff"] },
  completed: { refunded: ["system", "staff"] },
  cancelled: { refunded: ["system", "staff"] },
};

export class NotAllowed extends Error {
  constructor(public from: OrderStatus, public to: OrderStatus, public actor: Actor) {
    super(`An order cannot go from ${from} to ${to} by ${actor}`);
  }
}

export function assertMove(kind: Kind, from: OrderStatus, to: OrderStatus, actor: Actor): void {
  const who = (kind === "print" ? PRINT : DESIGN)[from]?.[to];
  if (!who?.includes(actor)) throw new NotAllowed(from, to, actor);
}

export const canMove = (kind: Kind, from: OrderStatus, to: OrderStatus, actor: Actor) => !!(kind === "print" ? PRINT : DESIGN)[from]?.[to]?.includes(actor);

/** Statuses where a maker or designer is still working on it for the customer. */
export const AT_WORK: OrderStatus[] = ["accepted", "printing", "ready", "dispatched", "delivered", "in_progress"];
/** Statuses where the maker is holding or making something, so it counts towards their workload. */
export const IN_WORKSHOP: OrderStatus[] = ["accepted", "printing"];
/** The customer can cancel by themselves, with a full refund, until printing starts. */
export const CUSTOMER_CAN_CANCEL: OrderStatus[] = ["finding_maker", "needs_customer", "waitlisted", "accepted"];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: "Waiting for payment",
  finding_maker: "Waiting for the maker to accept",
  accepted: "Accepted",
  printing: "Printing",
  ready: "Ready to collect",
  dispatched: "On its way",
  delivered: "Delivered",
  in_progress: "Design in progress",
  completed: "Finished",
  needs_customer: "Needs your decision",
  waitlisted: "On the waiting list",
  cancelled: "Cancelled",
  refunded: "Refunded",
};
