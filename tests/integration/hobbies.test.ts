import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listDesigns } from "@/server/catalogue/service";
import { db, schema } from "@/server/db";
import { findPrinters } from "@/server/matching/query";
import { listDesigners, saveDesignerProfile } from "@/server/people/designers";
import { listMakers } from "@/server/people/makers";
import { openShop } from "./shop";
import { designer, maker, place, profileOf, user } from "./world";

openShop();

describe("what people are into", () => {
  it("finds the makers, designers and designs for a hobby", async () => {
    await maker("Gardener", "coburg vic", { profile: { into: ["gardening", "bikes"], mat: "pink" } });
    await maker("Quiet One", "brunswick vic");
    const makers = async (into?: string) => (await listMakers({ includeDemo: false, into })).map((m) => [m.displayName, m.into, m.mat]);
    expect(await makers("gardening")).toEqual([["Gardener", ["gardening", "bikes"], "pink"]]);
    expect(await makers("space")).toEqual([]);
    expect(await makers()).toHaveLength(2);

    const mia = await designer("Mia Tran");
    await designer("Somebody Else");
    await saveDesignerProfile(mia.user.id, { ...profileOf("Mia Tran"), into: ["models"], mat: "rust" });
    expect((await listDesigners({ includeDemo: false, into: "models" })).map((d) => [d.displayName, d.into, d.mat])).toEqual([["Mia Tran", ["models"], "rust"]]);

    const u = await user("Noor"), row = { title: "Clip", summary: "Holds things.", creatorName: "Noor", creatorId: u.id, sourceId: "creators", licenceId: "authorised", categoryId: "home", status: "published" as const, publishedAt: new Date() };
    await db.insert(schema.designs).values([{ ...row, slug: "hose-clip", sourceRef: "a", into: ["gardening"] }, { ...row, slug: "plain-clip", sourceRef: "b" }]);
    expect((await listDesigns({ into: "gardening" })).items.map((d) => d.slug)).toEqual(["hose-clip"]);
    expect((await listDesigns({})).total).toBe(2);
  });

  it("never decides who is offered a job: that goes by distance, and by whose printer can do it", async () => {
    const near = await maker("Near", "brunswick vic"), far = await maker("Far", "geelong vic"), from = await place("coburg vic");
    const order = async () => (await findPrinters({ need: { size: [10, 10, 10], materialId: "pla", autoOrient: true }, method: "ship", from, limit: 5 })).map((c) => c.makerId);
    expect(await order()).toEqual([near.id, far.id]);
    await db.update(schema.makers).set({ into: ["space", "games", "bikes", "music", "fixing"] }).where(eq(schema.makers.id, far.id));
    expect(await order()).toEqual([near.id, far.id]);
  });
});
