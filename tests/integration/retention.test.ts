import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POLICY } from "@/config";
import { db, schema } from "@/server/db";
import { checkoutQuotes } from "@/server/orders/checkout";
import { createQuote } from "@/server/quotes/service";
import { forgetUnused } from "@/server/retention";
import { storage } from "@/server/storage";
import { binaryStl, boxTris } from "../shapes";
import { bought, contact, home, openShop, part, priced } from "./shop";
import { drain, maker, upload, visitor } from "./world";

const stripe = openShop();
const later = (days: number) => new Date(Date.now() + days * 86_400_000);
const paths = async () => new Map((await db.select().from(schema.files)).map((f) => [f.id, f.storageKey]));
const stored = async (keys: Iterable<string>) => (await Promise.all([...keys].map(async (k) => ((await storage().size(k)) === null ? null : k)))).filter((k) => k !== null);

describe("deleting what nobody needs", () => {
  it("forgets an upload nobody ordered, everything made from it, and the unfinished payment for it", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), q = await priced(v);
    await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
    await db.update(schema.checkouts).set({ status: "expired" });
    const all = [...(await paths()).values()];
    expect(all.length).toBeGreaterThan(2); // the upload, its mesh and a print project
    expect(await stored(all)).toHaveLength(all.length);

    expect(await forgetUnused(later(POLICY.keepUnusedDays - 1))).toEqual({ checkouts: 0, briefs: 0, quotes: 0, files: 0 });
    expect(await forgetUnused(later(POLICY.keepUnusedDays + 1))).toEqual({ checkouts: 1, briefs: 0, quotes: 1, files: all.length });
    await drain();
    expect((await paths()).size).toBe(0);
    expect(await stored(all)).toEqual([]);
    expect(await db.select().from(schema.orders)).toEqual([]);
  });

  it("does not stop halfway because there is more than fits in one step", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    for (let n = 0; n < 3; n++) {
      const v = visitor(), q = await priced(v);
      await checkoutQuotes(v, { quoteIds: [q.id], contact, shipTo: home, agreedTotalCents: q.price!.totalCents });
      await priced(v);
    }
    await db.update(schema.checkouts).set({ status: "expired" }).where(eq(schema.checkouts.status, "open"));
    expect(await forgetUnused(later(POLICY.keepUnusedDays + 1), 1)).toMatchObject({ checkouts: 3, quotes: 6 });
    expect((await db.select().from(schema.orders)).map((x) => x.id)).toEqual([o.id]);
    expect((await db.select().from(schema.quotes)).map((x) => x.id)).toEqual([o.quoteId]);
  });

  it("keeps an ordered part and what its price came from, even when someone else abandoned the same file", async () => {
    await maker("Coburg Prints", "coburg vic");
    const { o } = await bought(stripe);
    await priced(visitor()); // the same shape, uploaded by a stranger who left
    const [q] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, o.quoteId!));
    await forgetUnused(later(POLICY.keepUnusedDays + 1));
    await drain();
    const left = await paths();
    expect(left.has(q.modelFileId)).toBe(true);
    expect((await db.select().from(schema.quotes)).map((x) => x.id)).toEqual([q.id]);
    const [slice] = await db.select().from(schema.slices).where(eq(schema.slices.id, q.sliceId!));
    expect(left.has(slice.meshFileId)).toBe(true);
    expect(left.has(slice.projectFileId!)).toBe(true);
    expect(await stored(left.values())).toHaveLength(left.size);
  });

  it("keeps files that a design, a brief or a message still shows", async () => {
    const v = visitor(), [listed, spare] = [await upload(v, part, "listed.stl"), await upload(v, binaryStl(boxTris(20, 20, 20)), "spare.stl")];
    await db.insert(schema.designs).values({ slug: "x", title: "X", summary: "", description: "", creatorName: "A", sourceId: "creators", sourceRef: "x", categoryId: "home", licenceId: "authorised", modelFileId: listed.id, status: "hidden" });
    await drain();
    await forgetUnused(later(POLICY.keepUnusedDays + 1));
    const left = await paths();
    expect([left.has(listed.id), left.has(spare.id)]).toEqual([true, false]);
  });

  it("wipes what old emails said but keeps the record that they were sent", async () => {
    await maker("Coburg Prints", "coburg vic");
    await bought(stripe);
    const before = await db.select().from(schema.emails);
    await forgetUnused(later(POLICY.keepEmailDays + 1));
    const after = await db.select().from(schema.emails);
    expect(after).toHaveLength(before.length);
    expect(after.every((e) => e.html === "" && /^Removed after 365 days/.test(e.textBody) && e.subject)).toBe(true);
  });

  it("leaves an upload alone while its price is still being used", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), f = await upload(v, part, "part.stl");
    const id = await createQuote(v, { fileId: f.id }, null);
    await drain();
    await db.execute(sql`update quotes set updated_at = ${later(POLICY.keepUnusedDays)} where id = ${id}`);
    expect((await forgetUnused(later(POLICY.keepUnusedDays + 1))).files).toBe(0);
  });
});
