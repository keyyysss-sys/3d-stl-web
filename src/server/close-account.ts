import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { BRAND } from "../config";
import { NOT_PROVEN, waitingUnder } from "./auth/move";
import { db, schema, type Conn } from "./db";
import { emailLive, GONE, sendEmail } from "./email/outbox";
import { closeCheckout } from "./orders/attempts";
import { closeRequest } from "./requests/service";

const { users: U, orders: O, checkouts: C, designRequests: R, quotes: Q, makers: M, designers: De, auditLog: L } = schema;
const NOBODY = "Closed account", newId = sql`gen_random_uuid()::text`;
const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
class JustLooking extends Error {}
/** Something new came up between looking and doing. */
class Stopped extends Error { constructor(readonly stops: string[]) { super(stops.join(" ")); } }

/** Staff act on a request they have checked. An owner presses the button on their settings page. */
type By = "staff" | "owner";

/**
 * What the privacy page promises when an account is closed. Their name, email address and street go. The amounts, dates and
 * codes that tax law wants kept stay, and so does the business name and ABN of someone we paid. Works for guests too, by email
 * address. Nothing happens while anything is still under way.
 *
 * Anybody can make an account with somebody else's address, because it works before the address is confirmed. So when it is the
 * owner who asks, an address counts as theirs only once they have shown that they can read it. Otherwise a stranger could wipe
 * what you ordered as a guest.
 *
 * With `go` false it does all of it and then takes it back, so what it says it would do is what it does.
 */
export async function closeAccount(email: string, go: boolean, by: By = "staff"): Promise<{ stops: string[]; did: string[] }> {
  const who = email.trim().toLowerCase(), owner = by === "owner";
  const [u] = await db.select({ id: U.id, role: U.role, proven: U.emailVerified }).from(U).where(eq(U.email, who)), me = u?.id ?? null;
  if (owner && !me) return { stops: ["There is no such account."], did: [] };
  const known = !owner || u.proven;
  const theirs = (t: typeof O | typeof C | typeof R) => (!me ? sql`lower(${t.email}) = ${who}` : known ? or(eq(t.userId, me), sql`lower(${t.email}) = ${who}`)! : eq(t.userId, me));

  const stops = await unfinished(db, me, theirs(O), owner);
  if (u && u.role !== "member") stops.push(owner ? "You are staff. Ask another administrator to change your role to member first." : "They are staff. Change their role to member first.");
  if (stops.length) return { stops, did: [] };

  // `mine` are mailboxes that are theirs. `written` adds what they only typed somewhere, such as a different address for one order.
  const mine = new Set(known ? [who] : []), written = new Set<string>(), browsers = new Set<string>();
  for (const t of [O, C, R] as const) for (const r of await db.selectDistinct({ email: t.email, browser: t.visitorId }).from(t).where(theirs(t))) {
    if (r.email) written.add(r.email.toLowerCase());
    browsers.add(r.browser);
  }
  if (me) for (const r of await db.selectDistinct({ browser: Q.visitorId }).from(Q).where(eq(Q.userId, me))) browsers.add(r.browser);
  if (me) for (const r of await db.select({ email: De.schoolEmail, at: De.schoolConfirmedAt }).from(De).where(and(eq(De.userId, me), isNotNull(De.schoolEmail)))) (r.at ? mine : written).add(r.email!);
  // Addresses they signed in with before, and one they were about to move to.
  const moves = me ? and(eq(L.actorUserId, me), eq(L.action, "user.email")) : undefined, waiting = me ? eq(schema.verifications.identifier, waitingUnder(me)) : undefined;
  if (moves) for (const r of await db.select({ email: L.target, detail: L.detail }).from(L).where(moves)) (r.detail === NOT_PROVEN ? written : mine).add(r.email);
  if (waiting) for (const r of await db.select({ email: schema.verifications.value }).from(schema.verifications).where(waiting)) written.add(r.email);
  // Staff have looked at who is asking.
  if (!owner) for (const w of written) mine.add(w);
  for (const m of mine) written.delete(m);

  const did: string[] = [], note = (n: number | null, say: (n: number) => string) => { if (n) did.push(say(n)); };
  // Nobody may pay on a page that is still open for an order without a name on it.
  if (go) for (const c of await db.select({ id: C.id }).from(C).where(and(theirs(C), eq(C.status, "open")))) await closeCheckout(c.id, "The account was closed before paying.");
  const open = await db.select({ code: R.code, userId: R.userId, visitorId: R.visitorId }).from(R).where(and(theirs(R), eq(R.status, "open")));
  if (go) for (const r of open) await closeRequest(r, r.code);

  const found = await db.transaction(async (tx) => {
    // A payment or a new job may have arrived since we looked. From here on nothing of theirs can change, so what we see now is how it stays.
    await tx.select({ id: O.id }).from(O).where(theirs(O)).orderBy(O.id).for("update");
    if (me) for (const t of [M, De]) await tx.select({ id: t.id }).from(t).where(eq(t.userId, me)).for("update");
    const now = await unfinished(tx, me, theirs(O), owner);
    if (now.length) throw new Stopped(now);
    // Everything that is under one of these is about them, whatever address it went to.
    const { rows: [{ ids }] } = await tx.execute<{ ids: string[] }>(sql`select coalesce(array_agg(x.id::text), '{}') as ids from (
      select ${me}::uuid as id where ${me}::uuid is not null union select ${O.id} from ${O} where ${theirs(O)} union select ${C.id} from ${C} where ${theirs(C)} union select ${R.id} from ${R} where ${theirs(R)}
      union select ${Q.id} from ${Q} where ${me ? eq(Q.userId, me) : sql`false`} union select p.id from proposals p where p.request_id in (select ${R.id} from ${R} where ${theirs(R)})
      union select p.id from projects p where p.request_id in (select ${R.id} from ${R} where ${theirs(R)}) union select t.id from threads t where t.order_id in (select ${O.id} from ${O} where ${theirs(O)}) or t.request_id in (select ${R.id} from ${R} where ${theirs(R)})
      union select d.id from designers d where d.user_id = ${me}) x`);
    const names = (text: SQL, list: Iterable<string>) => sql`exists (select 1 from unnest(${sql.param([...list])}::text[]) w where position(w in ${text}) > 0)`;

    // Reviews and prices find whose they are through the order, so they come before it.
    const priced = or(me ? eq(Q.userId, me) : undefined, inArray(sql`lower(${Q.askEmail})`, [...mine]), inArray(Q.id, tx.select({ id: O.quoteId }).from(O).where(theirs(O))));
    const { rowCount: unordered } = await tx.delete(Q).where(and(priced, sql`not exists (select 1 from orders o where o.quote_id = ${Q.id})`));
    await tx.update(Q).set({ userId: null, visitorId: newId, destLat: null, destLng: null, askEmail: null, askNote: "" }).where(priced);
    note((await tx.update(schema.reviews).set({ authorName: "A customer" }).where(inArray(schema.reviews.orderId, tx.select({ id: O.id }).from(O).where(theirs(O))))).rowCount, (n) => `Take their name off ${some(n, "review")}`);
    const E = schema.emails;
    note((await tx.update(E).set({ toEmail: GONE, html: "", textBody: "Removed when the account was closed." }).where(or(inArray(sql`lower(${E.toEmail})`, [...mine]), and(inArray(sql`lower(${E.toEmail})`, [...written]), or(names(sql`${E.dedupeKey}`, ids), inArray(E.orderId, tx.select({ id: O.id }).from(O).where(theirs(O)))))))).rowCount, (n) => `Empty ${some(n, "email")} we wrote to them`);
    // Stripe's messages say who paid. Each has already been acted on, so only its number is worth keeping.
    const W = schema.webhookEvents;
    await tx.update(W).set({ payload: {} }).where(and(isNotNull(W.processedAt), or(names(sql`lower(${W.payload}::text)`, mine), names(sql`${W.payload}::text`, ids))));
    const blank = { userId: null, email: GONE, visitorId: newId };
    note((await tx.update(O).set({
      ...blank, customerName: NOBODY, accessTokenHash: newId, destLat: null, destLng: null,
      shipTo: sql`${O.shipTo} || ${JSON.stringify({ name: NOBODY, line1: "", line2: null })}::jsonb`,
    }).where(theirs(O))).rowCount, (n) => `Keep ${some(n, "order")} without their name, email or street address`);
    await tx.update(C).set({ ...blank, name: NOBODY }).where(theirs(C));
    note((await tx.delete(R).where(and(theirs(R), sql`not exists (select 1 from projects p where p.request_id = ${R.id})`))).rowCount, (n) => `Delete ${some(n, "brief")} nobody was hired for`);
    note((await tx.update(R).set({ ...blank, name: NOBODY, accessTokenHash: newId }).where(theirs(R))).rowCount, (n) => `Keep ${some(n, "design project")} without their name or email`);
    note(unordered, (n) => `Delete ${some(n, "price")} they never ordered`);
    // The counts stay, and one browser's steps stay together, but with the key thrown away nobody can say whose they were.
    await tx.update(schema.funnelEvents).set({ visitorId: sql`md5(${schema.funnelEvents.visitorId} || ${randomUUID()})` }).where(inArray(schema.funnelEvents.visitorId, [...browsers]));
    await tx.update(L).set({ target: NOBODY }).where(or(inArray(sql`lower(${L.target})`, [...mine]), moves));
    if (waiting) await tx.delete(schema.verifications).where(waiting);
    if (me) await closeUser(tx, me, note);
    await tx.insert(schema.auditLog).values({ action: "account.closed", target: me ?? "a guest", detail: owner ? "By its owner" : "From the command line" });
    // Tells whoever reads that mailbox, in case it was not them who pressed the button. The address goes as soon as it is sent.
    if (owner && u.proven && emailLive()) await sendEmail(tx, {
      kind: "account-closed", to: who, dedupeKey: `account-closed:${me}`, subject: "Your account is deleted",
      body: [`Your account on ${BRAND.name} is deleted, as you asked. This is the last message about it.`, "If you did not do this, somebody else got into your account. Answer this message straight away."],
    });
    if (!go) throw new JustLooking();
    return stops;
  }).catch((e) => { if (e instanceof Stopped) return e.stops; if (e instanceof JustLooking) return stops; throw e; });
  return found.length ? { stops: found, did: [] } : { stops, did };
}

/** Whoever we threw out stays thrown out. Otherwise the way back in would be to delete the account and start again. */
const stillOut = <T extends typeof M | typeof De>(t: T) => sql<T["$inferSelect"]["status"]>`case when ${t.status} = 'suspended' then 'suspended' else 'draft' end::provider_status`;
const KEPT = "Its name and ABN stay with us, because it was suspended";

async function closeUser(tx: Conn, me: string, note: (n: number | null, say: (n: number) => string) => void) {
  const D = schema.designs;
  // What somebody ordered or is pricing keeps its file. Nothing else is left of it.
  const { rowCount: unused } = await tx.delete(D).where(and(eq(D.creatorId, me), sql`not exists (select 1 from quotes q where q.design_id = ${D.id})`));
  const { rowCount: used } = await tx.update(D).set({ status: "hidden", featuredRank: null, creatorName: NOBODY, creatorUrl: null, description: "", search: "" }).where(eq(D.creatorId, me));
  note((unused ?? 0) + (used ?? 0), (n) => `Take down ${some(n, "design")} they listed`);

  const [maker] = await tx.update(M).set({ status: stillOut(M), bio: "", into: [], collectionNotes: "", addressLine1: null, lat: null, lng: null, precision: null, publicLat: null, publicLng: null }).where(eq(M.userId, me)).returning({ id: M.id, status: M.status });
  if (maker) {
    await tx.update(schema.printers).set({ status: "retired" }).where(eq(schema.printers.makerId, maker.id));
    const { rowCount: never } = await tx.delete(M).where(and(eq(M.id, maker.id), ne(M.status, "suspended"), sql`not exists (select 1 from orders o left join printers p on p.id = o.printer_id where ${maker.id} in (o.maker_id, p.maker_id)) and not exists (select 1 from assignments a where a.maker_id = ${maker.id})`));
    note(1, () => (never ? "Delete their workshop and its address" : `Take down their workshop and forget its address. ${maker.status === "suspended" ? KEPT : "Its name and ABN stay with the jobs they were given"}`));
  }
  const [designer] = await tx.update(De).set({ status: stillOut(De), headline: "", bio: "", company: null, into: [], links: [], course: null, school: null, schoolEmail: null, schoolConfirmedAt: null }).where(eq(De.userId, me)).returning({ id: De.id, status: De.status });
  if (designer) {
    await tx.update(schema.designerServices).set({ active: false }).where(eq(schema.designerServices.designerId, designer.id));
    await tx.delete(schema.portfolioItems).where(eq(schema.portfolioItems.designerId, designer.id));
    const { rowCount: never } = await tx.delete(De).where(and(eq(De.id, designer.id), ne(De.status, "suspended"), sql`not exists (select 1 from orders o where o.designer_id = ${designer.id}) and not exists (select 1 from projects p where p.designer_id = ${designer.id})`));
    note(1, () => (never ? "Delete their designer page and portfolio, and forget where they study" : `Take down their designer page and portfolio, and forget where they study. ${designer.status === "suspended" ? "The name stays with us, because it was suspended" : "The name stays with the projects they were hired for"}`));
  }

  // What nothing else points at goes with the next daily tidy-up.
  note((await tx.update(schema.files).set({ ownerId: null, visitorId: null }).where(eq(schema.files.ownerId, me))).rowCount, (n) => `Cut the tie to ${some(n, "uploaded file")}. Those no order or project needs are deleted within two days`);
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
async function unfinished(conn: Conn, me: string | null, ordered: SQL, owner: boolean): Promise<string[]> {
  const n = async (q: SQL) => (await conn.execute<{ n: number }>(q)).rows[0].n, over = sql`('completed', 'cancelled', 'refunded')`;
  const mine = sql`select ${O.id} from ${O} where ${ordered}`;
  const [buying, refunds, disputes, making, designing, owed] = await Promise.all([
    n(sql`select count(*)::int as n from ${O} where ${ordered} and ${notInArray(O.status, ["awaiting_payment", "completed", "cancelled", "refunded"])}`),
    n(sql`select count(*)::int as n from refunds r where r.order_id in (${mine}) and r.status in ('requested', 'approved', 'processing')`),
    // The bank asks us who bought it and where it went.
    n(sql`select count(*)::int as n from disputes d join payments p on p.id = d.payment_id where p.checkout_id in (select o.checkout_id from orders o where o.id in (${mine})) and d.status in ('needs_response', 'under_review', 'warning_needs_response', 'warning_under_review')`),
    n(sql`select count(*)::int as n from assignments a join printers p on p.id = a.printer_id join makers m on m.id = p.maker_id join orders o on o.id = a.order_id where m.user_id = ${me} and a.status in ('offered', 'accepted') and o.status not in ${over}`),
    n(sql`select count(*)::int as n from orders o join designers d on d.id = o.designer_id where d.user_id = ${me} and o.status not in ${over}`),
    n(sql`select count(*)::int as n from transfers t where t.payee_user_id = ${me} and t.status not in ('paid', 'reversed')`),
  ]);
  const They = owner ? "You" : "They", them = owner ? "you" : "them";
  return [
    buying && `${They} have ${some(buying, "unfinished order")}.`, refunds && `${They} are waiting for ${some(refunds, "refund")}.`,
    disputes && `${owner ? "Your" : "Their"} bank is still looking into ${some(disputes, "payment")}.`, making && `${They} have ${some(making, "print job")} to finish.`,
    designing && `${They} have ${some(designing, "design project")} to finish.`, owed && `We still owe ${them} for ${some(owed, "job")}.`,
  ].filter((s): s is string => !!s);
}
