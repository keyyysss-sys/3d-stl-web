import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as admin from "@/server/admin/service";
import { attachPastWork } from "@/server/auth";
import { db, schema } from "@/server/db";
import { readableFile } from "@/server/files/access";
import { cancelOrder, confirmReceived, reportProblem } from "@/server/orders/customer";
import { acceptOrder, giveUpOrder, markPosted, startPrinting } from "@/server/orders/maker";
import { makerJob, type MakerJobView } from "@/server/orders/maker-view";
import { createRequest } from "@/server/requests/service";
import { bought, openShop } from "./shop";
import { drain, maker, upload, user, visitor } from "./world";

const stripe = openShop();

/** The privacy page says a file can be opened by "the maker or designer working on it". This is when that starts and ends. */
describe("a customer's own file", () => {
  const setUp = async () => {
    const m = await maker("Coburg Prints", "coburg vic"), b = await bought(stripe);
    const [an] = await db.select().from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, b.q.modelFileId)), [slice] = await db.select().from(schema.slices);
    // The upload, the mesh we made from it and the slicer project are the same part three times.
    const files = [b.q.modelFileId, an.meshFileId!, slice.projectFileId!];
    const opens = (userId: string) => Promise.all(files.map(async (id) => !!(await readableFile({ userId, visitorId: null }, id))));
    return { ...b, m, opens };
  };
  const OPEN = [true, true, true], SHUT = [false, false, false];

  it("is open to the maker until the job is finished, and again while something is wrong with it", async () => {
    const { m, v, q, o, opens } = await setUp(), ada = { id: (await user("Ada", "admin")).id, role: "admin" as const };
    const page = async () => (await makerJob(m.user.id, o.code)) as MakerJobView;
    const linked = async () => { const p = await page(); return [p.file?.id, p.part.meshId, p.slice?.projectFileId].map(Boolean); };
    expect([await opens(m.user.id), await linked()]).toEqual([OPEN, OPEN]);
    await acceptOrder(m.user.id, o.id);
    await startPrinting(m.user.id, o.id);
    await markPosted(m.user.id, o.id, { carrier: "Sendle", trackingNumber: null });
    expect([await opens(m.user.id), await linked()]).toEqual([OPEN, OPEN]);

    await confirmReceived(o.id, v);
    await drain();
    expect([await opens(m.user.id), await linked()]).toEqual([SHUT, SHUT]);

    await reportProblem(o.id, v, { problem: "It is the wrong size or shape", detail: "The slot is too narrow." });
    expect([await opens(m.user.id), await linked()]).toEqual([OPEN, OPEN]);
    expect((await page()).problem).toBe("asked");

    const [r] = await db.select().from(schema.refunds);
    await admin.answerRefund(ada, r.id, { approve: true, amountCents: o.totalCents, note: "Sorry about that." });
    expect((await page()).problem).toBe("agreed");
    await drain();
    expect((await page()).order.status).toBe("refunded");
    expect([await opens(m.user.id), await linked()]).toEqual([SHUT, SHUT]);
    // It is still the customer's.
    expect(await readableFile(v, q.modelFileId)).not.toBeNull();
  });

  it("closes to a maker who hands the job back", async () => {
    const { m, o, opens } = await setUp();
    await acceptOrder(m.user.id, o.id);
    await giveUpOrder(m.user.id, o.id, "My printer broke");
    expect(await opens(m.user.id)).toEqual(SHUT);
  });

  it("closes to a maker who had not answered when the customer cancelled", async () => {
    const { m, v, o, opens } = await setUp();
    expect(await opens(m.user.id)).toEqual(OPEN);
    await cancelOrder(o.id, v);
    expect(await opens(m.user.id)).toEqual(SHUT);
  });

  it("opens on any device once a guest has made an account with the same email", async () => {
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
    const { q, o } = await setUp(), onPhone = visitor(), photo = await upload(onPhone, PNG, "broken gear.png", "photo"), sam = await user("Sam Nguyen"), other = await user("Other Person");
    await createRequest(onPhone, { kind: "repair", specialisationId: "replacement", title: "Washing machine gear", description: "The plastic drive gear has lost three teeth.", name: "Sam Nguyen", email: sam.email, whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [photo.id], designerIds: [] });
    await db.update(schema.orders).set({ email: sam.email }).where(eq(schema.orders.id, o.id));
    const mine = (who: { id: string }) => Promise.all([photo.id, q.modelFileId].map(async (id) => !!(await readableFile({ userId: who.id, visitorId: null }, id))));
    expect(await mine(sam)).toEqual([false, false]);
    for (const who of [sam, other]) await attachPastWork(who.id, who.email);
    expect(await mine(sam)).toEqual([true, true]);
    expect(await mine(other)).toEqual([false, false]);
  });
});
