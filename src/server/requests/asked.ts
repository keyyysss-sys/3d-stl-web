import { and, eq, inArray, sql } from "drizzle-orm";
import { POLICY } from "../../config";
import { count } from "../../lib/format";
import { schema, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { requestLink } from "../orders/core";

const { designRequests: Req, requestInvites: Inv, designers: D } = schema;

/**
 * Where a designer is up to with a brief they were sent. Worked out each time from what happened and never stored, so
 * somebody who passes, goes quiet or may no longer work here stops counting at once, and counts again if they come back.
 */
export type Standing = "quoted" | "looking" | "quiet" | "passed" | "away";

/** For queries over `request_invites` joined to `designers`. A message from either side shows they are still at it. */
export const standing = sql<Standing>`(case
  when ${Inv.declinedAt} is not null then 'passed'
  when ${D.status} <> 'active' then 'away'
  when exists (select 1 from proposals p where p.request_id = ${Inv.requestId} and p.designer_id = ${Inv.designerId} and p.status in ('submitted', 'accepted')) then 'quoted'
  when greatest(${Inv.createdAt}, (select t.last_message_at from threads t where t.request_id = ${Inv.requestId} and t.designer_id = ${Inv.designerId})) > now() - make_interval(days => ${sql.raw(String(POLICY.designerDays))}) then 'looking'
  else 'quiet' end)`;

/** Whether the customer can still expect something from them, so they take up one of the places. */
export const inPlay = (s: Standing) => s === "quoted" || s === "looking";
export const inPlaySql = sql`${standing} in ('quoted', 'looking')`;

/** What became of the people a customer asked, in a sentence, once nobody is working on it. */
export function whatBecame(asked: { name: string; standing: Standing }[]): string {
  const n = asked.length, quiet = asked.filter((a) => a.standing === "quiet").length, out = n - quiet, [one] = asked;
  if (n === 1) return `${one.name} ${{ passed: "cannot take it on", away: "no longer takes work here", quiet: "has not answered yet", quoted: "has sent a quote", looking: "is looking at it" }[one.standing]}.`;
  const nobody = n === 2 ? "Neither" : "None of them";
  return `You asked ${n} designers. ${!quiet ? `${nobody} can take it on` : !out ? `${nobody} has answered yet` : `${out === 1 ? "One" : out} cannot take it on and ${quiet === 1 ? "one has" : `${quiet} have`} not answered yet`}.`;
}

/**
 * Tells customers whose brief nobody is working on any more, once for each group of people they asked. Runs for one brief when
 * somebody drops out of it, and every hour for all of them, because going quiet happens without anybody doing anything.
 */
export async function tellNobody(conn: Conn, only?: { requestId: string } | { designerId: string }): Promise<number> {
  const rows = await conn.select({ r: Req, name: D.displayName, standing }).from(Inv).innerJoin(D, eq(D.id, Inv.designerId)).innerJoin(Req, eq(Req.id, Inv.requestId)).where(and(
    eq(Req.status, "open"),
    only && ("requestId" in only ? eq(Req.id, only.requestId) : inArray(Req.id, conn.select({ id: Inv.requestId }).from(Inv).where(eq(Inv.designerId, only.designerId)))),
    // Not about something from long ago, which they have surely sorted out some other way.
    sql`(select max(i.created_at) from request_invites i where i.request_id = ${Req.id}) > now() - make_interval(days => ${POLICY.keepUnusedDays})`,
    sql`not exists (select 1 from ${Inv} join ${D} on ${D.id} = ${Inv.designerId} where ${Inv.requestId} = ${Req.id} and ${inPlaySql})`,
  )).orderBy(Inv.createdAt, D.id);
  let told = 0;
  for (const asked of Map.groupBy(rows, (x) => x.r.id).values()) {
    const { r } = asked[0], subject = `Nobody has priced ${r.title} yet`, story = whatBecame(asked);
    // Without an address, their page about the brief says the same thing.
    const first = !!r.email && await sendEmail(conn, {
      kind: "brief-nobody", to: r.email, dedupeKey: `brief-nobody:${r.id}:${asked.length}`, subject,
      body: [story, "You can ask somebody else. Your words and photos go with it, so there is nothing to write again.", ...(asked.some((a) => a.standing === "quiet") ? [`Most people answer within ${count(POLICY.designerDays, "day")}. Anybody who has not can still send you a price.`] : [])],
      action: { label: "Choose somebody else", url: requestLink(r) },
    });
    if (!first) continue;
    await notify(conn, r.userId, { title: subject, body: story, href: `/requests/${r.code}` });
    told++;
  }
  return told;
}
