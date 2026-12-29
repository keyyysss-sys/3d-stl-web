import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { and, eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import * as tables from "@/server/db/schema";
import { db, schema } from "@/server/db";
import type { Viewer } from "@/server/files/service";
import { MODEL_FORMATS } from "@/server/mesh/types";
import { cancelOrder, confirmReceived } from "@/server/orders/customer";
import { checkoutQuotes } from "@/server/orders/checkout";
import { acceptOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { canMove } from "@/server/orders/state";
import { startPayoutSetup } from "@/server/payments/service";
import { acceptProposal, createRequest, submitProposal } from "@/server/requests/service";
import { leaveReview } from "@/server/reviews/service";
import journal from "../../db/migrations/meta/_journal.json";
import { BAD_ROWS } from "./bad-rows";
import { contact, home, openShop, priced } from "./shop";
import { designer, drain, maker, pay, upload, visitor } from "./world";

/**
 * What the database refuses, whoever asks. The other tests go through the site, which says no first and in better words. Here nothing
 * stands in front of the tables, because a rule that is only in our code holds until somebody writes a second piece of code.
 */
const stripe = openShop();
const O = schema.orders;
const mine = async (v: Viewer) => (await db.select().from(O).where(eq(O.visitorId, v.visitorId!)))[0];

/** Puts one print on the payment page. */
async function opened(v: Viewer) {
  const q = await priced(v);
  await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
  return mine(v);
}
async function paid(v: Viewer) {
  await pay(stripe, (await opened(v)).checkoutId);
  await drain();
  return mine(v);
}

/** A shop in which every kind of thing has happened once, all of it through the site. */
async function busyShop() {
  const [a, b] = [await maker("Coburg Prints", "coburg vic"), await maker("Geelong Prints", "geelong vic")], byMaker = new Map([[a.id, a], [b.id, b]]);
  for (const m of [a, b]) await startPayoutSetup(m.user, "/maker/payouts");
  await db.update(schema.payoutAccounts).set({ transfersActive: true });
  for (const p of await db.select().from(schema.payoutAccounts)) stripe.accounts.set(p.providerAccountId, { transfers: "active", payouts: "active" });

  // One print made, posted, checked, paid out and reviewed. One cancelled and refunded. One still waiting for its maker. One at the payment page.
  const done = visitor(), o = await paid(done), [asked] = await db.select().from(schema.assignments).where(eq(schema.assignments.orderId, o.id)), who = byMaker.get(asked.makerId)!.user.id;
  await acceptOrder(who, o.id);
  await startPrinting(who, o.id);
  await markPosted(who, o.id, { carrier: "Sendle", trackingNumber: "S1" });
  await confirmReceived(o.id, done);
  await leaveReview(done, o.code, { rating: 5, body: "Fits well." });
  const back = visitor();
  await cancelOrder((await paid(back)).id, back);
  await paid(visitor());
  await opened(visitor());

  // Somebody is designing something. Another brief has a quote, and a third has none.
  const [mia, jo] = [await designer("Mia Tran"), await designer("Jo Park")];
  const brief = { kind: "repair" as const, specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam", email: "sam@example.test", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week" as const, fileIds: [], designerIds: [mia.id, jo.id] };
  const offer = { priceCents: 12000, deliveryDays: 4, scope: "Measure, draw and send the files.", revisions: 1 }, customer = visitor();
  const hired = await createRequest(customer, brief), quoted = await createRequest(visitor(), brief);
  await createRequest(visitor(), brief);
  await submitProposal(mia.user.id, hired.code, offer);
  for (const code of [hired.code, quoted.code]) await submitProposal(jo.user.id, code, offer);
  await acceptProposal(customer, hired.code, (await db.select().from(schema.proposals).where(and(eq(schema.proposals.requestId, hired.id), eq(schema.proposals.designerId, mia.id))))[0].id);
  await pay(stripe, (await mine(customer)).checkoutId);

  // Prices given by hand: one answered, one not. Neither has been ordered.
  for (const answer of [{ answeredAt: new Date(), itemsCents: 2400, shippingCents: 900, productionDays: 2 }, {}]) await db.insert(schema.manualQuotes).values({ quoteId: (await priced(visitor())).id, printerId: a.printerId, ...answer });
  const f = await upload(visitor(), Buffer.from("solid x\nendsolid x"), "clip.stl");
  await db.insert(schema.designs).values({ slug: "clip", title: "Clip", summary: "A clip.", categoryId: "workshop", licenceId: "original", sourceId: "originals", sourceRef: "clip", creatorName: "Us", modelFileId: f.id, status: "published", publishedAt: new Date() });
  await drain();
}

/** Tries one thing and takes it back again. Says what stopped it. */
async function attempt(statement: string): Promise<string> {
  let said = "";
  await db.transaction(async (tx) => {
    const { rowCount } = await tx.execute(sql.raw(statement));
    await tx.execute(sql`set constraints all immediate`);
    said = rowCount === 0 ? "there was no such row to try it on" : "accepted";
    throw new Error("taken back");
  }).catch((e: Error & { cause?: { constraint?: string; message: string } }) => { said ||= e.cause ? `${e.cause.constraint ?? ""} ${e.cause.message}` : e.message; });
  return said;
}

it("refuses every row that must never exist, each by the rule that is there for it", async () => {
  await busyShop();
  const count = (await db.select({ status: O.status }).from(O)).map((o) => o.status).sort();
  expect(count).toEqual(["awaiting_payment", "completed", "finding_maker", "in_progress", "refunded"]);
  const wrong: string[] = [];
  for (const b of BAD_ROWS) {
    const said = await attempt(b.sql);
    if (!b.by.split("|").some((by) => (by.endsWith(" ") ? said.trimStart().startsWith(by) : said.includes(by)))) wrong.push(`${b.what}: ${said}`);
  }
  expect(wrong).toEqual([]);
  // A check nobody has tried only looks like one. A new one belongs on the list as well.
  const { rows } = await db.execute<{ name: string }>(sql`select conname as name from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace`);
  // `reviews_must_be_earned` compares a review with its order, which has either a maker or a designer, before this one is looked at.
  expect(rows.map((r) => r.name).filter((name) => !BAD_ROWS.some((b) => b.by === name))).toEqual(["reviews_one_subject"]);
});

it("lets only one of two refunds through when both are asked for at the same moment", async () => {
  await maker("Coburg Prints", "coburg vic");
  const o = await paid(visitor()), [p] = await db.select().from(schema.payments).where(eq(schema.payments.checkoutId, o.checkoutId));
  const ask = () => db.insert(schema.refunds).values({ orderId: o.id, paymentId: p.id, amountCents: Math.ceil(o.totalCents * 0.6), reason: "x", requestedBy: "staff", status: "approved" });
  expect((await Promise.allSettled([ask(), ask(), ask()])).filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

it("allows an order the same moves as the rule book in our code, and no others", async () => {
  const { rows } = await db.execute<{ kind: "print" | "design"; a: typeof O.$inferSelect.status; b: typeof O.$inferSelect.status; may: boolean }>(sql`select kind, a, b, order_may_move(kind, a, b) as may from unnest(enum_range(null::order_kind)) kind, unnest(enum_range(null::order_status)) a, unnest(enum_range(null::order_status)) b`);
  expect(rows).toHaveLength(2 * 13 * 13);
  expect(rows.filter((r) => r.may !== schema.actorType.enumValues.some((who) => canMove(r.kind, r.a, r.b, who)))).toEqual([]);
});

it("never takes a missing value for a yes", async () => {
  // Postgres lets a row through when a check comes out as neither true nor false, which is what comparing with nothing does.
  const { rows } = await db.execute<{ name: string; says: string }>(sql`select conname as name, pg_get_constraintdef(oid) as says from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace`);
  expect(rows.length).toBeGreaterThan(60);
  expect(rows.filter((r) => !r.says.endsWith(" IS TRUE))")).map((r) => r.name)).toEqual([]);
});

it("can find everything that points at a row without reading the whole table", async () => {
  // Deleting or renumbering the parent asks "who points at me?" for every row that goes.
  const { rows } = await db.execute<{ link: string }>(sql`
    select c.conrelid::regclass || '.' || a.attname as link from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null and i.indkey[0] = any (c.conkey))
      -- One that leaves out only the rows that point nowhere will do.
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = any (c.conkey) and pg_get_expr(i.indpred, i.indrelid) = '(' || a.attname || ' IS NOT NULL)')
    order by 1`);
  // Materials, licences and printer models are lists we ship with the site. Nothing here deletes one.
  expect(rows.map((r) => r.link)).toEqual(["designs.default_material_id", "designs.licence_id", "quotes.material_id", "slicer_profiles.material_id", "slicer_profiles.model_id"]);
});

it("is made by the migrations exactly as the code describes it", async () => {
  const last = journal.entries.at(-1)!, before = (await import(`../../db/migrations/meta/${String(last.idx).padStart(4, "0")}_snapshot.json`)).default;
  expect(await generateMigration(before, generateDrizzleJson(tables, before.id))).toEqual([]);
  const { rows: [{ says }] } = await db.execute<{ says: string }>(sql`select pg_get_constraintdef(oid) as says from pg_constraint where conname = 'model_analyses_format_ck'`);
  expect([...says.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()).toEqual([...MODEL_FORMATS].sort());
});
