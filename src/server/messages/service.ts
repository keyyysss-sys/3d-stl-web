import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { Refused } from "../errors";
import { getFile, ownsFile, type Viewer } from "../files/service";
import { orderLink, requestLink, site, tokenMatches, userEmail } from "../orders/core";

const { threads: T, messages: M } = schema;
type ThreadViewer = Viewer & { orderKeys?: Record<string, string> };

/** The job went to somebody else: another maker took it over, or the customer hired another designer. `t` is what the query calls the threads table. */
export const movedOn = (t: string) => sql<boolean>`(case when ${sql.raw(t)}.order_id is not null then ${sql.raw(t)}.maker_id is distinct from (select x.maker_id from orders x where x.id = ${sql.raw(t)}.order_id)
  else exists (select 1 from projects p where p.request_id = ${sql.raw(t)}.request_id and p.stage <> 'awaiting_payment' and p.designer_id <> ${sql.raw(t)}.designer_id) end)`;

/** A designer whose page is not live, on a brief nobody hired them for. Somebody who was hired may finish, so theirs stays open. */
const cannotTake = sql<boolean>`(threads.designer_id is not null and exists (select 1 from designers d where d.id = threads.designer_id and d.status <> 'active')
  and not exists (select 1 from projects p where p.request_id = threads.request_id and p.designer_id = threads.designer_id and p.stage <> 'awaiting_payment'))`;

async function context(threadId: string) {
  const [t] = await db.select({ t: T, o: schema.orders, r: schema.designRequests, m: schema.makers, d: schema.designers, moved: movedOn("threads"), cannotTake }).from(T)
    .leftJoin(schema.orders, eq(schema.orders.id, T.orderId)).leftJoin(schema.designRequests, eq(schema.designRequests.id, T.requestId))
    .leftJoin(schema.makers, eq(schema.makers.id, T.makerId)).leftJoin(schema.designers, eq(schema.designers.id, T.designerId)).where(eq(T.id, threadId));
  if (!t) throw new Refused("We could not find that conversation.", 404);
  const subject = (t.o ?? t.r)!;
  return { thread: t.t, subject, order: t.o, request: t.r, moved: t.moved, cannotTake: t.cannotTake, provider: { userId: (t.m ?? t.d)!.userId, name: (t.m ?? t.d)!.displayName, kind: t.m ? ("maker" as const) : ("designer" as const) } };
}

/**
 * A conversation has exactly two sides. Staff can read it but not write as either. Once the job has gone to somebody else
 * nobody can: each page shows the conversation with whoever has the job, so a message here would not be found.
 */
export async function sideOf(viewer: ThreadViewer, threadId: string) {
  const { moved, cannotTake: away, ...c } = await context(threadId), s = c.subject, key = viewer.orderKeys?.[s.code];
  const side = viewer.userId && viewer.userId === c.provider.userId ? ("provider" as const)
    : (viewer.userId && s.userId === viewer.userId) || (viewer.visitorId && s.visitorId === viewer.visitorId) || (key && tokenMatches(s, key)) ? ("customer" as const)
    : viewer.staff ? ("staff" as const) : null;
  if (!side) throw new Refused("We could not find that conversation.", 404);
  const why = away && !moved ? (side === "provider" ? "Your profile is suspended or still being checked" : `${c.provider.name} no longer takes work here`)
    : c.provider.kind === "designer" ? `${side === "customer" ? "You" : "The customer"} hired another designer` : side === "provider" ? "You no longer have this job" : `${c.provider.name} no longer has this job`;
  return { ...c, side, /** Why it is over, if it is. */ ended: moved || away ? `${why}, so this conversation has ended.` : null };
}

const AT_ONCE = 500;
/** The newest messages, oldest of them first. Page 2 is the ones before those, and so on back to the very first. */
export async function readThread(viewer: ThreadViewer, threadId: string, asked = 1) {
  const c = await sideOf(viewer, threadId), total = await db.$count(M, eq(M.threadId, threadId));
  const page = Math.max(1, Math.min(asked, Math.ceil(total / AT_ONCE))), skip = (page - 1) * AT_ONCE;
  const rows = (await db.select().from(M).where(eq(M.threadId, threadId)).orderBy(desc(M.createdAt), desc(M.id)).limit(AT_ONCE).offset(skip)).reverse();
  const files = rows.length ? await db.select({ messageId: schema.messageFiles.messageId, id: schema.files.id, filename: schema.files.filename, contentType: schema.files.contentType, bytes: schema.files.bytes }).from(schema.messageFiles).innerJoin(schema.files, eq(schema.files.id, schema.messageFiles.fileId)).where(inArray(schema.messageFiles.messageId, rows.map((r) => r.id))) : [];
  return { ...c, page, total, /** Which message of them all the page starts with. */ first: total - skip - rows.length + 1, messages: rows.map((r) => ({ id: r.id, sender: r.sender, body: r.body, at: r.createdAt, mine: (r.sender === "customer") === (c.side === "customer") && c.side !== "staff", files: files.filter((f) => f.messageId === r.id) })) };
}

export async function markRead(viewer: ThreadViewer, threadId: string): Promise<void> {
  const c = await sideOf(viewer, threadId);
  if (c.side !== "staff") await db.update(T).set(c.side === "customer" ? { customerReadAt: new Date() } : { providerReadAt: new Date() }).where(eq(T.id, threadId));
}

export async function sendMessage(viewer: ThreadViewer, threadId: string, i: { body: string; fileIds: string[]; /** Our answer to an earlier try never reached them. */ again?: boolean }): Promise<void> {
  const c = await sideOf(viewer, threadId);
  if (c.side === "staff") throw new Refused("Staff can read conversations but not write in them.", 403);
  if (c.ended) throw new Refused(c.ended, 409);
  const body = i.body.trim();
  if (!body && !i.fileIds.length) throw new Refused("Write a message or add a file first.");
  if (body.length > 5000) throw new Refused("That message is too long. Please keep it under 5,000 characters.");
  for (const id of i.fileIds) {
    const f = await getFile(id);
    if (!f || f.status !== "stored" || !ownsFile(f, viewer)) throw new Refused("One of your files did not finish uploading. Please add it again.");
  }
  const sender = c.side === "customer" ? "customer" : c.provider.kind;
  await db.transaction(async (tx) => {
    // One at a time, so a second try finds the first.
    await tx.select({ id: T.id }).from(T).where(eq(T.id, threadId)).for("update");
    if (i.again) {
      const [last] = await tx.select().from(M).where(and(eq(M.threadId, threadId), eq(M.sender, sender), gt(M.createdAt, new Date(Date.now() - 3600_000)))).orderBy(desc(M.createdAt)).limit(1);
      const files = last ? await tx.select().from(schema.messageFiles).where(eq(schema.messageFiles.messageId, last.id)) : [];
      if (last?.body === body && files.length === i.fileIds.length && files.every((f) => i.fileIds.includes(f.fileId))) return;
    }
    const [m] = await tx.insert(M).values({ threadId, sender, senderUserId: viewer.userId, body }).returning();
    if (i.fileIds.length) await tx.insert(schema.messageFiles).values(i.fileIds.map((fileId) => ({ messageId: m.id, fileId })));
    await tx.update(T).set({ lastMessageAt: new Date(), ...(c.side === "customer" ? { customerReadAt: new Date() } : { providerReadAt: new Date() }) }).where(eq(T.id, threadId));
    // At most one email per person per conversation every half hour, so a chat does not flood an inbox.
    const slot = Math.floor(Date.now() / 1800_000);
    const toCustomer = c.side !== "customer";
    const from = toCustomer ? c.provider.name : ("customerName" in c.subject ? c.subject.customerName : c.subject.name).split(" ")[0];
    const to = toCustomer ? c.subject.email : (await userEmail(tx, c.provider.userId)).email;
    const inApp = toCustomer ? (c.order ? `/orders/${c.order.code}` : `/requests/${c.request!.code}`) : c.order ? `/maker/jobs/${c.order.code}` : `/designer/requests/${c.request!.code}`;
    await notify(tx, toCustomer ? c.subject.userId : c.provider.userId, { title: `${from} sent you a message`, body: body.slice(0, 140), href: `${inApp}#messages` });
    // Somebody who has not told us their email finds it on the page about their brief.
    if (to) await sendEmail(tx, { kind: "new-message", to, orderId: c.order?.id, dedupeKey: `new-message:${threadId}:${toCustomer ? "c" : "p"}:${slot}`, subject: `${from} sent you a message about ${c.subject.title}`, body: [body ? body.slice(0, 600) : "They sent you a file."], action: { label: "Reply", url: toCustomer ? (c.order ? orderLink(c.order) : requestLink(c.request!)) : site(inApp) } });
  });
}

/**
 * Which conversations are somebody's: about their order or their brief, or with them as the maker or the designer. Each of the four has an index.
 * Asked in one go with `or`, the database reads every conversation there is, and the count below is on every page of an account.
 * They come as a list, so that it looks up just those. From `in (…)` it expects thousands and reads the whole table after all.
 */
const theirs = (userId: string) => sql`any(array(select x.id from threads x where x.order_id in (select id from orders where user_id = ${userId})
  union select x.id from threads x where x.request_id in (select id from design_requests where user_id = ${userId})
  union select x.id from threads x where x.maker_id in (select id from makers where user_id = ${userId})
  union select x.id from threads x where x.designer_id in (select id from designers where user_id = ${userId})))`;

/** How many conversations have something new for them, on either side. */
export async function unreadMessages(userId: string): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from threads t left join orders o on o.id = t.order_id left join design_requests r on r.id = t.request_id left join makers m on m.id = t.maker_id left join designers d on d.id = t.designer_id
    where t.id = ${theirs(userId)} and t.last_message_at is not null and case when coalesce(m.user_id, d.user_id) = ${userId}
      then t.last_message_at > coalesce(t.provider_read_at, 'epoch') and not (t.maker_id is not null and ${movedOn("t")})
      else t.last_message_at > coalesce(t.customer_read_at, 'epoch') end`);
  return rows[0].n;
}

/** Conversations for a signed-in person, on either side, newest first. A maker who lost the job cannot open its page, so theirs goes from the list. */
/** How many conversations the list shows, newest first. */
export const LISTED = 100;
export async function inbox(userId: string) {
  const { rows } = await db.execute<{ id: string; title: string; code: string; kind: string; side: string; other: string; other_slug: string | null; last_at: Date; preview: string | null; unread: boolean }>(sql`
    select t.id, coalesce(o.title, r.title) as title, coalesce(o.code, r.code) as code, case when o.id is null then 'request' else 'order' end as kind,
      case when coalesce(m.user_id, d.user_id) = ${userId} then 'provider' else 'customer' end as side,
      case when coalesce(m.user_id, d.user_id) = ${userId} then split_part(coalesce(o.customer_name, r.name), ' ', 1) else coalesce(m.display_name, d.display_name) end as other, d.slug as other_slug,
      coalesce(t.last_message_at, t.created_at) as last_at, lm.body as preview,
      t.last_message_at is not null and t.last_message_at > coalesce(case when coalesce(m.user_id, d.user_id) = ${userId} then t.provider_read_at else t.customer_read_at end, 'epoch') as unread
    from threads t left join orders o on o.id = t.order_id left join design_requests r on r.id = t.request_id left join makers m on m.id = t.maker_id left join designers d on d.id = t.designer_id
    left join lateral (select body from messages where thread_id = t.id order by created_at desc limit 1) lm on true
    where t.id = ${theirs(userId)} and (o.user_id = ${userId} or r.user_id = ${userId} or (m.user_id = ${userId} and not ${movedOn("t")}) or d.user_id = ${userId}) and t.last_message_at is not null
    order by last_at desc limit ${LISTED}`);
  return rows;
}

export async function threadFor(where: { orderId: string; makerId: string } | { requestId: string; designerId: string }) {
  const [t] = await db.select().from(T).where("orderId" in where ? and(eq(T.orderId, where.orderId), eq(T.makerId, where.makerId)) : and(eq(T.requestId, where.requestId), eq(T.designerId, where.designerId)));
  return t;
}
