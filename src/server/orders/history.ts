import type { schema } from "../db";
import type { OrderStatus } from "./state";

type Event = Pick<typeof schema.orderEvents.$inferSelect, "id" | "createdAt" | "actor" | "message" | "toStatus">;

const DID: Partial<Record<OrderStatus, string>> = {
  accepted: "You accepted this job.", printing: "You started printing.", ready: "You marked it ready to collect.", dispatched: "You posted it.", finding_maker: "You handed this job back.",
};

/** The log is written for the customer. This retells it for the person doing the work. */
export function historyFor(events: Event[], customer: string): { id: string; at: Date; message: string }[] {
  return events.map((e) => {
    let message = e.message;
    if (e.actor === "customer") message = message.replace(/^You /, `${customer} `).replace("your designer", "you").replace("the maker can be paid", "you can be paid");
    else if (e.actor === "designer") message = `You sent ${/version \d+/.exec(message)?.[0] ?? "your files"}.`;
    else if (e.actor === "maker") message = e.toStatus === "delivered" ? "You handed it over." : ((e.toStatus && DID[e.toStatus]) ?? message);
    else if (/^Sent to /.test(message)) message = "Sent to you.";
    return { id: e.id, at: e.createdAt, message };
  });
}
