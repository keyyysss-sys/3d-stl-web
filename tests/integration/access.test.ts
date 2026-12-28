import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db, schema } from "@/server/db";
import { readableFile } from "@/server/files/access";
import { checkUpload, claimVisitorWork, startUpload } from "@/server/files/service";
import { addPortfolioItem, removeService, saveService, submitDesigner } from "@/server/people/designers";
import { distanceKm } from "@/server/geo";
import { listMakers, savePrinter, saveMakerProfile, setPrinterStatus } from "@/server/people/makers";
import { createQuote, getQuote, updateQuote } from "@/server/quotes/service";
import { findPrinters } from "@/server/matching/query";
import { listDesigns, submitDesign } from "@/server/catalogue/service";
import { itemsFromTree } from "@/server/catalogue/nasa";
import { syncSource } from "@/server/catalogue/sync";
import { asciiStl, binaryStl, boxTris } from "../shapes";
import { designer, drain, maker, place, upload, user, visitor, wipe } from "./world";

afterAll(closeDb);
beforeEach(wipe);

describe("private files and quotes", () => {
  it("keeps an upload to the browser or account that made it", async () => {
    const v = visitor();
    const f = await upload(v, binaryStl(boxTris(10, 10, 10)), "secret part.stl");
    await drain();
    expect(await readableFile(v, f.id)).not.toBeNull();
    expect(await readableFile(visitor(), f.id)).toBeNull();
    expect(await readableFile({ userId: null, visitorId: null }, f.id)).toBeNull();
    // The mesh we derive from it is just as private.
    const [a] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, f.id));
    expect(await readableFile(visitor(), a.meshFileId!)).toBeNull();
    const id = await createQuote(v, { fileId: f.id }, null);
    await expect(getQuote(visitor(), id)).rejects.toThrow(/could not find/);
    await expect(updateQuote(visitor(), id, { quantity: 5 })).rejects.toThrow(/could not find/);
    await expect(createQuote(visitor(), { fileId: f.id }, null)).rejects.toThrow();
  });

  it("moves a visitor's work to their account when they sign up, and nobody else's", async () => {
    const mine = visitor(), other = visitor();
    const f = await upload(mine, binaryStl(boxTris(10, 10, 10)), "a.stl");
    const g = await upload(other, binaryStl(boxTris(11, 10, 10)), "b.stl");
    const u = await user("New Person");
    await db.transaction((tx) => claimVisitorWork(tx, mine.visitorId!, u.id));
    const signedIn = { userId: u.id, visitorId: visitor().visitorId };
    expect(await readableFile(signedIn, f.id)).not.toBeNull();
    expect(await readableFile(signedIn, g.id)).toBeNull();
  });

  it("refuses files that are not what they say they are", async () => {
    expect(() => checkUpload({ filename: "run.exe", bytes: 100, purpose: "model" })).toThrow();
    expect(() => checkUpload({ filename: "big.stl", bytes: 10 ** 12, purpose: "model" })).toThrow(/large|limit|MB/i);
    const v = visitor();
    await expect(upload(v, Buffer.from("<html><script>alert(1)</script></html>"), "photo.png", "photo")).rejects.toThrow();
    await expect(startUpload({ userId: null, visitorId: null }, { filename: "a.stl", bytes: 100, purpose: "model" })).rejects.toThrow();
  });
});

describe("maker privacy and rules", () => {
  it("never puts a maker's address or true position in public data", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const [row] = await db.select().from(schema.makers).where(eq(schema.makers.id, m.id));
    const [pub] = await listMakers({ includeDemo: false });
    const text = JSON.stringify(pub);
    expect(text).not.toMatch(/Private Street/);
    expect(text).not.toMatch(/"(lat|lng|precision|postcode|addressLine1)":/);
    // By distance, because a shift due east or west leaves the latitude almost as it was.
    expect(distanceKm({ lat: row.lat!, lng: row.lng! }, { lat: pub.publicLat!, lng: pub.publicLng! })).toBeGreaterThan(0.29);
    const [c] = await findPrinters({ need: { size: [10, 10, 10], materialId: "pla", autoOrient: true }, method: "ship", from: null, limit: 1 });
    expect(JSON.stringify(c)).not.toMatch(/Private Street/);
  });

  it("starts distances from the spot a maker's device gave, until they clear it or move", async () => {
    const u = await user("Exact Maker"), p = await place("coburg vic");
    const at = { displayName: "Exact", bio: "", addressLine1: "1 A St", suburb: p.suburb, state: p.state, postcode: p.postcode, dailyPrintHours: 8, maxOpenJobs: 2, handlingDays: 1, cutoffHour: 12, workdays: [1], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false };
    const spot = { lat: p.lat + 0.02, lng: p.lng - 0.01 }, middle = { lat: p.lat, lng: p.lng, precision: "locality" };
    expect(await saveMakerProfile(u.id, at)).toMatchObject(middle);
    const exact = await saveMakerProfile(u.id, at, spot);
    expect(exact).toMatchObject({ ...spot, precision: "device" });
    const shown = distanceKm(spot, { lat: exact.publicLat!, lng: exact.publicLng! });
    expect(shown).toBeGreaterThan(0.29);
    expect(shown).toBeLessThan(0.71);
    // Changing something else leaves it alone. Moving house does not.
    expect(await saveMakerProfile(u.id, { ...at, bio: "New words" })).toMatchObject({ ...spot, precision: "device" });
    expect(await saveMakerProfile(u.id, { ...at, addressLine1: "9 B St" })).toMatchObject(middle);
    await saveMakerProfile(u.id, at, spot);
    expect(await saveMakerProfile(u.id, at, null)).toMatchObject(middle);
    // Filled in on holiday.
    await expect(saveMakerProfile(u.id, at, { lat: -16.92, lng: 145.77 })).rejects.toThrow(/from Coburg/);
  });

  it("refuses materials the printer cannot safely or officially use", async () => {
    const u = await user("Careful Maker");
    const p = await place("coburg vic");
    await saveMakerProfile(u.id, { displayName: "Careful", bio: "", addressLine1: "1 A St", suburb: p.suburb, state: p.state, postcode: p.postcode, dailyPrintHours: 8, maxOpenJobs: 2, handlingDays: 1, cutoffHour: 12, workdays: [1, 2], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false });
    const base = { modelId: "anycubic-kobra-3", nickname: "K3", nozzleHardened: false, hasEnclosure: false, hasFiltration: false, limitations: "", hourlyRateCents: 300, setupFeeCents: 0, minimumJobCents: 0 };
    const mat = (materialId: string) => [{ materialId, pricePerKgCents: 5000, inStock: true, colours: [{ name: "Black", hex: "#000000" }] }];
    await expect(savePrinter(u.id, null, { ...base, materials: mat("abs") })).rejects.toThrow();
    await expect(savePrinter(u.id, null, { ...base, modelId: "bambu-p1s", hasEnclosure: true, materials: mat("abs") })).rejects.toThrow(/fumes/);
    const { id } = await savePrinter(u.id, null, { ...base, materials: mat("pla") });
    // Someone else cannot change it.
    const m2 = await maker("Other", "geelong vic");
    await expect(savePrinter(m2.user.id, id, { ...base, materials: mat("pla") })).rejects.toThrow(/could not find/);
    await expect(setPrinterStatus(m2.user.id, id, "paused")).rejects.toThrow(/could not find/);
  });

  it("checks a printer again when its owner claims new equipment, but not for a price change", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const mine = { modelId: "bambu-p1s", nickname: "Main", nozzleHardened: false, hasEnclosure: true, hasFiltration: true, limitations: "", hourlyRateCents: 450, setupFeeCents: 500, minimumJobCents: 0, materials: [{ materialId: "pla", pricePerKgCents: 4500, inStock: true, colours: [{ name: "Black", hex: "#1c1c1c" }] }] };
    const state = async () => (await db.select().from(schema.printers))[0].verification;
    expect((await savePrinter(m.user.id, m.printerId, mine)).checking).toBe(false);
    expect(await state()).toBe("verified");
    expect((await savePrinter(m.user.id, m.printerId, { ...mine, nozzleHardened: true })).checking).toBe(true);
    expect(await state()).toBe("pending");
    await db.update(schema.printers).set({ verification: "rejected" });
    await savePrinter(m.user.id, m.printerId, mine);
    expect(await state()).toBe("pending");
  });

  it("takes a designer for checking only once customers would have something to look at", async () => {
    const d = await designer("Priya Designs");
    const status = async () => (await db.select().from(schema.designers))[0].status;
    await db.update(schema.designers).set({ status: "draft" });
    await expect(submitDesigner(d.user.id)).rejects.toThrow(/at least one service/);
    await saveService(d.user.id, null, { title: "Replacement parts", description: "I measure and redraw broken plastic parts.", pricing: "fixed", priceCents: 9000, deliveryDays: 5 });
    await expect(submitDesigner(d.user.id)).rejects.toThrow(/at least one piece of work/);
    await addPortfolioItem(d.user.id, { title: "Dishwasher wheel", description: "", imageFileId: null, externalUrl: "https://example.test/wheel" });
    await submitDesigner(d.user.id);
    expect(await status()).toBe("pending_review");
  });

  it("keeps a profile to a length somebody would read", async () => {
    const d = await designer("Priya Designs"), SV = schema.designerServices, PI = schema.portfolioItems;
    const service = { title: "Replacement parts", description: "I measure and redraw broken plastic parts.", pricing: "fixed" as const, priceCents: 9000, deliveryDays: 5 }, work = { title: "Dishwasher wheel", description: "", imageFileId: null, externalUrl: "https://example.test/wheel" };
    await db.insert(SV).values(Array.from({ length: 20 }, () => ({ ...service, designerId: d.id })));
    await db.insert(PI).values(Array.from({ length: 30 }, (_, position) => ({ ...work, position, designerId: d.id })));
    await expect(saveService(d.user.id, null, service)).rejects.toThrow(/20 services/);
    await expect(addPortfolioItem(d.user.id, work)).rejects.toThrow(/30 pieces/);
    // Changing one still works, and so does adding one after another has gone.
    const [one] = await db.select().from(SV);
    await saveService(d.user.id, one.id, { ...service, priceCents: 9500 });
    await removeService(d.user.id, one.id);
    await saveService(d.user.id, null, service);

    const m = await maker("Coburg Prints", "coburg vic"), [p] = await db.select().from(schema.printers);
    await db.insert(schema.printers).values(Array.from({ length: 29 }, () => ({ ...p, id: undefined })));
    const another = { modelId: "bambu-p1s", nickname: "Main", nozzleHardened: false, hasEnclosure: true, hasFiltration: true, limitations: "", hourlyRateCents: 450, setupFeeCents: 500, minimumJobCents: 0, materials: [{ materialId: "pla", pricePerKgCents: 4500, inStock: true, colours: [{ name: "Black", hex: "#000000" }] }] };
    await expect(savePrinter(m.user.id, null, another)).rejects.toThrow(/30 printers/);
    await setPrinterStatus(m.user.id, m.printerId, "retired");
    await savePrinter(m.user.id, null, another);
  });

  it("does not offer a printer until staff have checked it, or while it is paused", async () => {
    const m = await maker("Coburg Prints", "coburg vic");
    const find = () => findPrinters({ need: { size: [10, 10, 10], materialId: "pla", autoOrient: true }, method: "ship", from: null, limit: 5 });
    expect(await find()).toHaveLength(1);
    await db.update(schema.printers).set({ verification: "pending" });
    expect(await find()).toHaveLength(0);
    await db.update(schema.printers).set({ verification: "verified" });
    await setPrinterStatus(m.user.id, m.printerId, "paused");
    expect(await find()).toHaveLength(0);
  });
});

describe("design library", () => {
  const submission = (o: object) => ({ title: "Cable clip", summary: "Holds one cable.", description: "", categoryId: "desk", licenceId: "cc-by-4", sourceUrl: null, creatorName: "Ana Maker", confirmsRights: true, modelFileId: "", imageFileId: "", ...o });
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");

  it("holds a creator's design for a person to check, and spots the same file twice", async () => {
    const [cat] = await db.select().from(schema.categories);
    const licences = await db.select().from(schema.licences);
    const cc = licences.find((l) => l.allowsPaidPrinting && !["original", "nasa", "authorised"].includes(l.id))!;
    const u = await user("Ana Maker"), v = { userId: u.id, visitorId: null };
    const model = await upload(v, binaryStl(boxTris(20, 10, 5)), "clip.stl");
    const image = await upload(v, PNG, "clip.png", "photo");
    const base = { categoryId: cat.id, licenceId: cc.id, modelFileId: model.id, imageFileId: image.id };
    await expect(submitDesign(u, v, submission({ ...base, confirmsRights: false }))).rejects.toThrow(/confirm/);
    await submitDesign(u, v, submission(base));
    expect((await listDesigns({})).total).toBe(0);
    // Until it is public, its name is not given away to somebody else who has the file.
    const other = await user("Ben"), o = { userId: other.id, visitorId: null }, [copy, picture] = [await upload(o, binaryStl(boxTris(20, 10, 5)), "x.stl"), await upload(o, PNG, "x.png", "photo")];
    await expect(submitDesign(other, o, submission({ ...base, title: "Mine", modelFileId: copy.id, imageFileId: picture.id }))).rejects.toThrow(/^Somebody has already sent us this exact file/);
    await db.update(schema.designs).set({ status: "published", publishedAt: new Date() });
    expect((await listDesigns({ q: "cable" })).items.map((d) => d.title)).toEqual(["Cable clip"]);
    expect((await listDesigns({ q: "teapot" })).total).toBe(0);
    const again = await upload(v, binaryStl(boxTris(20, 10, 5)), "renamed.stl");
    await expect(submitDesign(u, v, submission({ ...base, modelFileId: again.id }))).rejects.toThrow(/already listed as Cable clip/);
  });

  it("syncs a permitted source: skips logos and kits, survives failures, and is quiet the second time", async () => {
    const blob = (path: string, sha = path, size = 9000) => ({ path, type: "blob", sha, size });
    const tree = [
      blob("3D Printing/Hammer/hammer.stl"), blob("3D Printing/Hammer/hammer.png"), blob("3D Printing/NASA Logo/logo.stl"), blob("3D Printing/Kit/a.stl"), blob("3D Printing/Kit/b.stl"),
      blob("3D Printing/Broken Link/x.stl"), blob("3D Printing/Copy/copy.stl"), blob("3D Models/Not Printable/y.stl"),
    ];
    expect(itemsFromTree(tree).map((i) => i.title)).toEqual(["Broken Link", "Copy", "Hammer"]);
    let downloads = 0;
    const fetcher = (async (u: string | URL) => {
      const url = String(u);
      if (url.includes("/git/trees/")) return Response.json({ tree, truncated: false });
      downloads++;
      if (url.includes("Broken")) return new Response("gone", { status: 404 });
      return new Response(new Uint8Array(url.endsWith(".png") ? PNG : asciiStl(boxTris(30, 20, 10))));
    }) as typeof fetch;
    // GitHub lists "Copy" before "Hammer" and both hold the same bytes.
    const first = await syncSource("nasa", { fetcher });
    expect(first).toMatchObject({ status: "succeeded", seen: 3, created: 1, duplicates: 1 });
    expect(first.error).toMatch(/Broken Link: 404/);
    const [d] = await db.select().from(schema.designs);
    expect(d).toMatchObject({ status: "pending_review", creatorName: "NASA", licenceId: "nasa" });
    expect(d.sourceUrl).toMatch(/^https:\/\/github.com\/nasa/);
    const before = downloads;
    const second = await syncSource("nasa", { fetcher });
    expect(second).toMatchObject({ seen: 3, created: 0, updated: 0, skipped: 1 });
    expect(downloads - before).toBeLessThan(before);
    // The source going down leaves the library alone and is on record.
    await expect(syncSource("nasa", { fetcher: (async () => new Response("", { status: 503 })) as typeof fetch })).rejects.toThrow(/503/);
    expect(await db.select().from(schema.designs)).toHaveLength(1);
    expect((await db.select().from(schema.designSyncRuns)).map((r) => r.status).sort()).toEqual(["failed", "succeeded", "succeeded"]);
  });
});
