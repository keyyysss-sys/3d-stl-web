import { whySuspended } from "@/server/orders/maker-view";
import { Notice } from "./bits";
import { Contact } from "./clauses";
import { SUSPENDED } from "./words";

/** Why, what it means, and who to ask. On the page, because an email may not have arrived. */
export async function Suspended({ userId, kind }: { userId: string; kind: keyof typeof SUSPENDED }) {
  const why = await whySuspended(userId, kind);
  return (
    <Notice tone="problem" title={SUSPENDED[kind]}>
      {why && <p className="mb-2 max-w-prose font-text text-base">{why}</p>}
      <p className="max-w-prose">You will not get new {kind === "maker" ? "jobs" : "briefs"}. Finish the work you have already taken on, unless we tell you otherwise. If you think this is wrong, write to <Contact />.</p>
    </Notice>
  );
}
