import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as admin from "@/server/admin/service";
import { db, schema } from "@/server/db";
import { getFile, startAnalysis, storeDerived } from "@/server/files/service";
import { createQuote, getQuote, setUnits } from "@/server/quotes/service";
import { quoteView } from "@/server/quotes/view";
import { storage } from "@/server/storage";
import { binaryStl, boxTris, stepBox } from "../shapes";
import { openShop } from "./shop";
import { drain, maker, place, upload, user, visitor } from "./world";

openShop();

describe("a file drawn in the wrong unit", () => {
  it("is read again in inches, priced at the new size, and can be put back", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), f = await upload(v, binaryStl(boxTris(4, 3, 2)), "bracket.stl");
    const id = await createQuote(v, { fileId: f.id }, await place("brunswick vic"));
    await drain();
    let view = await quoteView(v, id);
    expect(view.part).toMatchObject({ size: [4, 3, 2], unit: "mm" });
    expect(view.part!.issues.map((i) => i.code)).toContain("tiny");

    await setUnits(v, id, "in");
    await drain();
    view = await quoteView(v, id);
    expect(view.part!.size.map((n) => Math.round(n * 10) / 10)).toEqual([101.6, 76.2, 50.8]);
    expect(view.part).toMatchObject({ unit: "in", issues: [] });
    const { modelFileId } = await getQuote(v, id);
    // The maker downloads the copy, so what they print is the size that was priced.
    expect(await getFile(modelFileId)).toMatchObject({ resizedFrom: f.id, filename: "bracket (inches).stl", visitorId: v.visitorId });

    // Going back and forth does not pile up copies, and never scales a copy of a copy.
    await setUnits(v, id, "cm");
    await setUnits(v, id, "in").catch(() => null);
    await drain();
    await setUnits(v, id, "in");
    expect((await getQuote(v, id)).modelFileId).toBe(modelFileId);
    await setUnits(v, id, "mm");
    expect((await getQuote(v, id)).modelFileId).toBe(f.id);
    expect(await db.select().from(schema.files).where(eq(schema.files.resizedFrom, f.id))).toHaveLength(2);
    await expect(setUnits(v, id, "m")).rejects.toThrow(/nobody can print/);
    await expect(setUnits(visitor(), id, "in")).rejects.toThrow(/could not find/);
  });

  it("makes one copy when two presses arrive together", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), f = await upload(v, binaryStl(boxTris(5, 3, 2)), "bracket.stl"), to = await place("brunswick vic");
    const [a, b] = [await createQuote(v, { fileId: f.id }, to), await createQuote(v, { fileId: f.id }, to)];
    await drain();
    await Promise.all([setUnits(v, a, "in"), setUnits(v, b, "in")]);
    expect(await db.select().from(schema.files).where(eq(schema.files.resizedFrom, f.id))).toHaveLength(1);
    expect((await getQuote(v, a)).modelFileId).toBe((await getQuote(v, b)).modelFileId);
  });

  it("does not ask about files that state their own unit", async () => {
    await maker("Coburg Prints", "coburg vic");
    const v = visitor(), id = await createQuote(v, { fileId: (await upload(v, stepBox(40, 30, 25), "block.step")).id }, await place("brunswick vic"));
    await drain();
    expect((await quoteView(v, id)).part).toMatchObject({ unit: null });
  });
});

describe("listing an imported model", () => {
  const boss = async () => { const u = await user("Ada Admin", "admin"); return { id: u.id, role: "admin" as const }; };
  async function imported(size: [number, number, number], o: Partial<typeof schema.designs.$inferInsert> = {}) {
    const file = await storeDerived({ data: binaryStl(boxTris(...size)), filename: "crater.stl", contentType: "model/stl", purpose: "model" });
    await startAnalysis(db, file);
    const [d] = await db.insert(schema.designs).values({ slug: `crater-${file.id.slice(-6)}`, title: "Gale Crater, Mars", summary: "A terrain model", description: "", search: "crater", creatorName: "NASA", categoryId: "learn", licenceId: "nasa", sourceId: "nasa", sourceRef: file.id, contentSha: file.sha256, modelFileId: file.id, status: "pending_review", ...o }).returning();
    await drain();
    return d;
  }
  const now = async (id: string) => (await db.select().from(schema.designs).where(eq(schema.designs.id, id)))[0];

  it("cannot be listed until it is a size somebody can print", async () => {
    const s = await boss(), big = await imported([304, 304, 50]), small = await imported([0.6, 0.5, 0.5]);
    await expect(admin.reviewDesign(s, big.id, { approve: true, note: "" })).rejects.toThrow(/Nobody could print this/);
    await expect(admin.reviewDesign(s, small.id, { approve: true, note: "" })).rejects.toThrow(/Nobody could print this/);
    await admin.resizeDesign(s, big.id, 200);
    await drain();
    await admin.reviewDesign(s, big.id, { approve: true, note: "" });
    const d = await now(big.id), copy = (await getFile(d.modelFileId!))!;
    expect(d.status).toBe("published");
    expect(copy).toMatchObject({ resizedFrom: big.modelFileId });
    const [a] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, copy.id));
    expect([a.sizeX, a.sizeY, a.sizeZ].map((n) => Math.round(n! * 10) / 10)).toEqual([200, 200, 32.9]);
    // The file NASA published is still there, byte for byte.
    const source = (await getFile(big.modelFileId!))!;
    expect((await storage().get(source.storageKey)).equals(binaryStl(boxTris(304, 304, 50)))).toBe(true);
  });

  it("leaves other people's listings and no-changes licences alone", async () => {
    const s = await boss(), u = await user("Cora Creator");
    await expect(admin.resizeDesign(s, (await imported([304, 304, 50], { creatorId: u.id, licenceId: "cc-by", sourceId: "creators" })).id, 200)).rejects.toThrow(/ask them/);
    await expect(admin.resizeDesign(s, (await imported([305, 304, 50], { licenceId: "cc-by-nd" })).id, 200)).rejects.toThrow(/does not allow changes/);
  });
});
