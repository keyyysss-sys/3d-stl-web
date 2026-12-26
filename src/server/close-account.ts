import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";
import { waitingUnder } from "./auth/move";
import { db, schema, type Conn } from "./db";
import { closeRequest } from "./requests/service";

const { users: U, orders: O, checkouts: C, designRequests: R, quotes: Q, makers: M, designers: De, auditLog: L } = schema;
const NOBODY = "Closed account", GONE = "closed@account.invalid", newId = sql`gen_random_uuid()::text`;
const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
class JustLooking extends Error {}

/**
 * What the privacy page promises when someone asks us to close their account. Their name, email address and
 * street go. The amounts, dates and codes that tax law wants kept stay, and so does the business name and ABN
 * of someone we paid. Works for guests too, by email address. Nothing happens while anything is still under way.
 *
 * With `go` false it does all of it and then takes it back, so what it says it would do is what it does.
 */
export async function closeAccount(email: string, go: boolean): Promise<{ stops: string[]; did: string[] }> {
  const who = email.trim().toLowerCase();
  const [u] = await db.select({ id: U.id, role: U.role }).from(U).where(eq(U.email, who)), me = u?.id ?? null;
  const theirs = (t: typeof O | typeof C | typeof R) => (me ? or(eq(t.userId, me), sql`lower(${t.email}) = ${who}`)! : sql`lower(${t.email}) = ${who}`);

  const stops = await unfinished(db, me, theirs(O));
  if (u && u.role !== "member") stops.push("They are staff. Change their role to member first.");
  if (stops.length) return { stops, did: [] };

  // People sometimes order with a different address from the one they sign in with.
  const written = new Set([who]), browsers = new Set<string>();
  for (const t of [O, C, R] as const) for (const r of await db.selectDistinct({ email: t.email, browser: t.visitorId }).from(t).where(theirs(t))) {
    if (r.email) written.add(r.email.toLowerCase());
    browsers.add(r.browser);
  }
  if (me) for (const r of await db.selectDistinct({ browser: Q.visitorId }).from(Q).where(eq(Q.userId, me))) browsers.add(r.browser);
  if (me) for (const r of await db.select({ email: De.schoolEmail }).from(De).where(and(eq(De.userId, me), isNotNull(De.schoolEmail)))) written.add(r.email!);
  // Addresses they signed in with before, and one they were about to move to.
  const moves = me ? and(eq(L.actorUserId, me), eq(L.action, "user.email")) : undefined, waiting = me ? eq(schema.verifications.identifier, waitingUnder(me)) : undefined;
  if (moves) for (const r of await db.select({ email: L.target }).from(L).where(moves)) written.add(r.email);
  if (waiting) for (const r of await db.select({ email: schema.verifications.value }).from(schema.verifications).where(waiting)) written.add(r.email);

  const did: string[] = [], note = (n: number | null, say: (n: number) => string) => { if (n) did.push(say(n)); };
  const open = await db.select({ code: R.code, userId: R.userId, visitorId: R.visitorId }).from(R).where(and(theirs(R), eq(R.status, "open")));
  if (go) for (const r of open) await closeRequest(r, r.code);

  await db.transaction(async (tx) => {
    // Reviews and prices find whose they are through the order, so they come before it.
    const priced = or(me ? eq(Q.userId, me) : undefined, inArray(sql`lower(${Q.askEmail})`, [...written]), inArray(Q.id, tx.select({ id: O.quoteId }).from(O).where(theirs(O))));
    const { rowCount: unordered } = await tx.delete(Q).where(and(priced, sql`not exists (select 1 from orders o where o.quote_id = ${Q.id})`));
    await tx.update(Q).set({ userId: null, visitorId: newId, destLat: null, destLng: null, askEmail: null, askNote: "" }).where(priced);
    note((await tx.update(schema.reviews).set({ authorName: "A customer" }).where(inArray(schema.reviews.orderId, tx.select({ id: O.id }).from(O).where(theirs(O))))).rowCount, (n) => `Take their name off ${some(n, "review")}`);
    const blank = { userId: null, email: GONE, visitorId: newId };
    note((await tx.update(O).set({
      ...blank, customerName: NOBODY, accessTokenHash: newId, destLat: null, destLng: null,
      shipTo: sql`${O.shipTo} || ${JSON.stringify({ name: NOBODY, line1: "", line2: null })}::jsonb`,
    }).where(theirs(O))).rowCount, (n) => `Keep ${some(n, "order")} without their name, email or street address`);
    await tx.update(C).set({ ...blank, name: NOBODY }).where(theirs(C));
    note((await tx.delete(R).where(and(theirs(R), sql`not exists (select 1 from projects p where p.request_id = ${R.id})`))).rowCount, (n) => `Delete ${some(n, "brief")} nobody was hired for`);
    note((await tx.update(R).set({ ...blank, name: NOBODY, accessTokenHash: newId }).where(theirs(R))).rowCount, (n) => `Keep ${some(n, "design project")} without their name or email`);
    note(unordered, (n) => `Delete ${some(n, "price")} they never ordered`);
    note((await tx.update(schema.emails).set({ toEmail: GONE, html: "", textBody: "Removed when the account was closed." }).where(inArray(sql`lower(${schema.emails.toEmail})`, [...written]))).rowCount, (n) => `Empty ${some(n, "email")} we wrote to them`);
    // The counts stay, and one browser's steps stay together, but with the key thrown away nobody can say whose they were.
    await tx.update(schema.funnelEvents).set({ visitorId: sql`md5(${schema.funnelEvents.visitorId} || ${randomUUID()})` }).where(inArray(schema.funnelEvents.visitorId, [...browsers]));
    // Stripe's messages say who paid. Each has already been acted on, so only its number is worth keeping.
    const W = schema.webhookEvents;
    await tx.update(W).set({ payload: {} }).where(and(isNotNull(W.processedAt), or(...[...written].map((w) => sql`position(${w} in lower(${W.payload}::text)) > 0`))));
    await tx.update(L).set({ target: NOBODY }).where(inArray(sql`lower(${L.target})`, [...written]));
    if (waiting) await tx.delete(schema.verifications).where(waiting);
    if (me) await closeUser(tx, me, note);
    await tx.insert(schema.auditLog).values({ action: "account.closed", target: me ?? "a guest", detail: "From the command line" });
    if (!go) throw new JustLooking();
  }).catch((e) => { if (!(e instanceof JustLooking)) throw e; });
  return { stops, did };
}

async function closeUser(tx: Conn, me: string, note: (n: number | null, say: (n: number) => string) => void) {
  note((await tx.update(schema.designs).set({ status: "hidden", featuredRank: null }).where(eq(schema.designs.creatorId, me))).rowCount, (n) => `Take down ${some(n, "design")} they listed`);

  const [maker] = await tx.update(M).set({ status: "draft", bio: "", collectionNotes: "", addressLine1: null, lat: null, lng: null, precision: null, publicLat: null, publicLng: null }).where(eq(M.userId, me)).returning({ id: M.id });
  if (maker) {
    await tx.update(schema.printers).set({ status: "retired" }).where(eq(schema.printers.makerId, maker.id));
    note(1, () => "Take down their workshop and forget its address. Its name and ABN stay with the jobs they were paid for");
  }
  const [designer] = await tx.update(De).set({ status: "draft", headline: "", bio: "", links: [], course: null, school: null, schoolEmail: null, schoolConfirmedAt: null }).where(eq(De.userId, me)).returning({ id: De.id });
  if (designer) {
    await tx.update(schema.designerServices).set({ active: false }).where(eq(schema.designerServices.designerId, designer.id));
    await tx.delete(schema.portfolioItems).where(eq(schema.portfolioItems.designerId, designer.id));
    note(1, () => "Take down their designer page and portfolio, and forget where they study. The name stays with the projects they were paid for");
  }

  // What nothing else points at goes with the next daily tidy-up that finds it old enough.
  note((await tx.update(schema.files).set({ ownerId: null, visitorId: null }).where(eq(schema.files.ownerId, me))).rowCount, (n) => `Cut the tie to ${some(n, "uploaded file")}. Those no order or project needs are deleted within 60 days of being sent`);
  // Payments we made have to say who to, so somebody who was paid keeps an empty account behind them.
  const { rowCount: deleted } = await tx.execute(sql`delete from users u where u.id = ${me} and not exists (select 1 from makers where user_id = u.id) and not exists (select 1 from designers where user_id = u.id)
    and not exists (select 1 from transfers where payee_user_id = u.id) and not exists (select 1 from payout_accounts where user_id = u.id)`);
  if (!deleted) {
    for (const t of [schema.sessions, schema.accounts, schema.addresses, schema.savedItems, schema.notifications] as const) await tx.delete(t).where(eq(t.userId, me));
    await tx.update(U).set({ name: NOBODY, email: `closed-${me}@account.invalid`, emailVerified: false, image: null }).where(eq(U.id, me));
  }
  note(1, () => "Delete their sign-in, saved things and notices");
}

/** What still needs this person, in words. */
async function unfinished(conn: Conn, me: string | null, ordered: ReturnType<typeof sql>): Promise<string[]> {
  const n = async (q: ReturnType<typeof sql>) => (await conn.execute<{ n: number }>(q)).rows[0].n, over = sql`('completed', 'cancelled', 'refunded')`;
  const mine = sql`select ${O.id} from ${O} where ${ordered}`;
  const [buying, refunds, making, designing, owed] = await Promise.all([
    n(sql`select count(*)::int as n from ${O} where ${ordered} and ${notInArray(O.status, ["completed", "cancelled", "refunded"])}`),
    n(sql`select count(*)::int as n from refunds r where r.order_id in (${mine}) and r.status in ('requested', 'approved', 'processing')`),
    n(sql`select count(*)::int as n from assignments a join printers p on p.id = a.printer_id join makers m on m.id = p.maker_id join orders o on o.id = a.order_id where m.user_id = ${me} and a.status in ('offered', 'accepted') and o.status not in ${over}`),
    n(sql`select count(*)::int as n from orders o join designers d on d.id = o.designer_id where d.user_id = ${me} and o.status not in ${over}`),
    n(sql`select count(*)::int as n from transfers t where t.payee_user_id = ${me} and t.status not in ('paid', 'reversed')`),
  ]);
  return [
    buying && `They have ${some(buying, "unfinished order")}.`, refunds && `They are waiting for ${some(refunds, "refund")}.`, making && `They have ${some(making, "print job")} to finish.`,
    designing && `They have ${some(designing, "design project")} to finish.`, owed && `We still owe them for ${some(owed, "job")}.`,
  ].filter((s): s is string => !!s);
}
