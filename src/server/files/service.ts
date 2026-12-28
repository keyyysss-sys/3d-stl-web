import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema, type Conn } from "../db";
import { tellStaff } from "../email/outbox";
import { env } from "../env";
import { enqueue } from "../jobs/queue";
import { formatFromName } from "../mesh/types";
import { storage, UPLOAD_MINUTES, type UploadTarget } from "../storage";
import { cleanName, disposition } from "../../lib/filename";
import { uuidv7 } from "../../lib/ids";
import { Refused } from "../errors";
import { cleanPhoto } from "./pictures";

export type FileRow = typeof schema.files.$inferSelect;
export type Purpose = FileRow["purpose"];
/** Who is asking: a signed-in person, an anonymous browser, or both. */
export type Viewer = { userId: string | null; visitorId: string | null; staff?: boolean; /** Stands for the address they are at. */ from?: string; /** Keys from private links this browser has followed, by order or brief code, or by the id of a price. */ orderKeys?: Record<string, string> };

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif"];
const IMAGE_LIMIT_MB = 25;
/** The only kinds that open in the browser. Anything else, including SVG, is a download. */
export const PICTURES = ["image/jpeg", "image/png", "image/webp"];
const mb = (n: number) => n * 1024 * 1024;
/** On our own disk the last bit stays free. The database may be on the same one, and it stops working when there is nothing left. */
const KEEP_FREE = mb(1024);

/** Checks a proposed upload before any bytes move, with messages a customer can act on. */
export function checkUpload(i: { filename: string; bytes: number; purpose: Purpose }): void {
  const ext = i.filename.toLowerCase().split(".").pop() ?? "";
  const model = formatFromName(i.filename);
  const image = ["jpg", "jpeg", "png", "webp", "heic", "heif", "avif"].includes(ext);
  if (!(i.bytes > 0)) throw new Refused("That file is empty.");
  if (i.purpose === "model" && !model) {
    throw new Refused(ext === "f3d" || ext === "sldprt" || ext === "ipt" ? "That is a CAD project file. Export it as STEP or STL and upload that." : "We can read STL, 3MF, OBJ and STEP files.");
  }
  if ((i.purpose === "photo" || i.purpose === "portfolio") && !image) throw new Refused("Please choose a photo: JPEG, PNG, WebP or HEIC.");
  if (["attachment", "delivery"].includes(i.purpose) && !model && !image && !["pdf", "zip", "dxf", "svg"].includes(ext)) throw new Refused("You can attach photos, PDFs, drawings, ZIP files and 3D models.");
  const limit = image ? IMAGE_LIMIT_MB : env().MAX_UPLOAD_MB;
  if (i.bytes > mb(limit)) throw new Refused(`That file is ${Math.ceil(i.bytes / mb(1))} MB. The limit is ${limit} MB.`);
}

function typeFor(filename: string): string {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  return ({ stl: "model/stl", "3mf": "model/3mf", obj: "model/obj", step: "model/step", stp: "model/step", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", avif: "image/avif", pdf: "application/pdf", zip: "application/zip", svg: "image/svg+xml", dxf: "image/vnd.dxf" } as Record<string, string>)[ext] ?? "application/octet-stream";
}

/** Step one of an upload: reserve a row and hand back somewhere to send the bytes. */
export async function startUpload(viewer: Viewer, i: { filename: string; bytes: number; purpose: Purpose }): Promise<{ id: string; upload: UploadTarget }> {
  const filename = cleanName(i.filename);
  checkUpload({ ...i, filename });
  // A file nobody owns could never be opened or cleaned up.
  if (!viewer.userId && !viewer.visitorId) throw new Refused("Please allow cookies so we can keep your file private to you.");
  const id = uuidv7();
  const contentType = typeFor(filename);
  const storageKey = `incoming/${id}`;
  const room = await storage().disk?.room();
  if (room !== undefined && room < i.bytes + KEEP_FREE) {
    console.error(JSON.stringify({ level: "error", msg: "the disk is nearly full, so uploads are refused" }));
    await tellStaff(db, {
      kind: "staff-disk", dedupeKey: `staff-disk:${new Date().toISOString().slice(0, 10)}`, subject: "The disk is nearly full, so nobody can upload",
      body: ["The site stops taking files when less than 1 GB is free, because the database needs the rest.", "Free some space on the server, or give it a bigger disk. Uploads work again by themselves after that."],
    });
    throw new Refused("We cannot take any more files right now. Please try again later.", 503);
  }
  await db.transaction(async (tx) => {
    await tx.insert(schema.files).values({ id, ownerId: viewer.userId, visitorId: viewer.visitorId, purpose: i.purpose, filename, contentType, bytes: i.bytes, storageKey });
    // Cleared once the address has run out, whether they finished or walked away half way.
    await enqueue(tx, "storage.remove", { key: storageKey }, { runAt: new Date(Date.now() + (UPLOAD_MINUTES + 5) * 60_000), maxAttempts: 10, background: true });
  });
  return { id, upload: await storage().uploadTarget(id, storageKey, contentType, i.bytes) };
}

export async function getFile(id: string, conn: Conn = db): Promise<FileRow | undefined> {
  return (await conn.select().from(schema.files).where(eq(schema.files.id, id)))[0];
}

/**
 * Where to send somebody who may have this file, when it is big and lives in a bucket. The site would have to hold all of it in memory
 * to pass it on, and some hosts cut a long answer off: Netlify does after 20 MB. Null means the site hands it over itself.
 */
export async function linkTo(f: Pick<FileRow, "bytes" | "contentType" | "filename" | "storageKey">): Promise<string | null> {
  if (f.bytes <= mb(4) || PICTURES.includes(f.contentType)) return null;
  return storage().link(f.storageKey, { contentType: f.contentType, disposition: disposition("attachment", f.filename) });
}

export const ownsFile = (f: Pick<FileRow, "ownerId" | "visitorId">, v: Viewer) => (!!v.userId && f.ownerId === v.userId) || (!!v.visitorId && f.visitorId === v.visitorId);

/** Big files are looked at two at a time. Each has to be in memory as a whole for that, and a crowd of them would not fit. */
const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];
let turn = 0;
function inTurn<T>(bytes: number, look: () => Promise<T>): Promise<T> {
  if (bytes <= mb(4)) return look();
  const lane = turn++ % lanes.length, mine = lanes[lane].then(look);
  lanes[lane] = mine.catch(() => {});
  return mine;
}

/** Step two: check what actually arrived, clean photos, and start analysing models. */
export async function completeUpload(viewer: Viewer, id: string): Promise<FileRow> {
  const file = await getFile(id);
  if (!file || !ownsFile(file, viewer)) throw new Refused("We could not find that upload.", 404);
  if (file.status === "stored") return file;
  if (file.status === "rejected") throw new Refused("We could not use that file. Please add it again.");
  const pending = and(eq(schema.files.id, id), eq(schema.files.status, "pending"));
  const refuse = async (why: unknown): Promise<never> => {
    await storage().remove(file.storageKey);
    await db.update(schema.files).set({ status: "rejected" }).where(pending);
    throw why;
  };
  const sent = await storage().size(file.storageKey);
  if (!sent) throw new Refused("The upload did not finish. Please try again.");
  try {
    // Before reading it: a bucket takes whatever it is sent, however large.
    checkUpload({ filename: file.filename, bytes: sent, purpose: file.purpose });
  } catch (e) {
    return refuse(e);
  }
  const { storageKey, ...checked } = await inTurn(sent, async () => {
    let data = await storage().get(file.storageKey, sent), { contentType, filename } = file;
    if (IMAGE_TYPES.includes(contentType)) {
      data = await cleanPhoto(data).catch(refuse);
      contentType = "image/jpeg";
      filename = filename.replace(/\.\w+$/, ".jpg");
    }
    // The upload address still works for a while, so what was checked moves to a place that no address was ever given out for.
    // Otherwise a small part could be priced and then swapped for a big one.
    const sha256 = createHash("sha256").update(data).digest("hex"), storageKey = `${file.purpose}/${id}/${sha256.slice(0, 16)}`;
    await storage().put(storageKey, data, contentType);
    return { storageKey, sha256, bytes: data.length, contentType, filename };
  });
  const stored = await db.transaction(async (tx) => {
    const [row] = await tx.update(schema.files).set({ status: "stored", storageKey, ...checked }).where(pending).returning();
    if (!row) return null;
    if (formatFromName(row.filename)) await startAnalysis(tx, row, { from: viewer.from });
    return row;
  });
  if (stored) return stored;
  // Two "finished" messages can arrive together. The first one decides, and the other leaves nothing behind.
  if ((await getFile(id))?.storageKey !== storageKey) await storage().remove(storageKey);
  return completeUpload(viewer, id);
}

/** Queues geometry analysis once per file. */
export async function startAnalysis(conn: Conn, file: FileRow, o: { background?: boolean; from?: string } = {}): Promise<void> {
  const format = formatFromName(file.filename);
  if (!format) return;
  const [known] = await conn.select({ status: schema.modelAnalyses.status }).from(schema.modelAnalyses).where(eq(schema.modelAnalyses.fileId, file.id));
  if (known?.status === "ready") return;
  await conn.insert(schema.modelAnalyses).values({ fileId: file.id, format }).onConflictDoNothing();
  await enqueue(conn, "model.analyse", { fileId: file.id, from: o.from }, { dedupeKey: `analyse:${file.id}`, maxAttempts: 2, background: o.background });
}

/** Saves bytes the server produced itself, such as a normalised mesh or a slicer project. */
export async function storeDerived(i: { data: Uint8Array; filename: string; contentType: string; purpose?: Purpose; ownerId?: string | null; visitorId?: string | null; resizedFrom?: string; scale?: number }, conn: Conn = db): Promise<FileRow> {
  const id = uuidv7();
  const storageKey = `${i.purpose ?? "derived"}/${id}/${i.filename.replace(/[^\w.-]/g, "_")}`;
  await storage().put(storageKey, i.data, i.contentType);
  const [row] = await conn.insert(schema.files).values({
    id, storageKey, ownerId: i.ownerId ?? null, visitorId: i.visitorId ?? null, resizedFrom: i.resizedFrom, scale: i.scale, purpose: i.purpose ?? "derived", status: "stored", filename: i.filename,
    contentType: i.contentType, bytes: i.data.length, sha256: createHash("sha256").update(i.data).digest("hex"),
  }).returning();
  return row;
}

/** When someone signs in, what they did anonymously in this browser becomes theirs. From then on we also know where to write about it. */
export async function claimVisitorWork(conn: Conn, visitorId: string, userId: string): Promise<void> {
  const { files, quotes, orders, checkouts, designRequests, savedItems: S } = schema;
  const email = sql`(select u.email from users u where u.id = ${userId})`;
  await conn.update(files).set({ ownerId: userId }).where(and(eq(files.visitorId, visitorId), isNull(files.ownerId)));
  await conn.update(quotes).set({ userId, askEmail: sql`case when ${quotes.status} = 'manual_requested' then coalesce(${quotes.askEmail}, ${email}) else ${quotes.askEmail} end` }).where(and(eq(quotes.visitorId, visitorId), isNull(quotes.userId)));
  await conn.update(checkouts).set({ userId }).where(and(eq(checkouts.visitorId, visitorId), isNull(checkouts.userId)));
  await conn.update(orders).set({ userId }).where(and(eq(orders.visitorId, visitorId), isNull(orders.userId)));
  await conn.update(designRequests).set({ userId, email: sql`coalesce(${designRequests.email}, ${email})` }).where(and(eq(designRequests.visitorId, visitorId), isNull(designRequests.userId)));
  // What they had saved both here and in their account is kept once.
  await conn.delete(S).where(and(eq(S.visitorId, visitorId), sql`exists (select 1 from saved_items o where o.user_id = ${userId} and (o.design_id, o.designer_id, o.printer_id) is not distinct from (${S.designId}, ${S.designerId}, ${S.printerId}))`));
  await conn.update(S).set({ userId, visitorId: null }).where(eq(S.visitorId, visitorId));
}

