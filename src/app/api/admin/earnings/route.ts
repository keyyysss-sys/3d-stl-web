import { asCsv, half, paidPerQuarter } from "@/server/admin/earnings";
import { getViewer } from "@/server/auth/viewer";
import { db, schema } from "@/server/db";
import { fromElsewhere } from "@/server/http";

/** The file for the tax office. It names everybody we paid, so only administrators get it, and the log says who took it. */
export async function GET(req: Request) {
  const { user } = await getViewer(), period = half.safeParse(new URL(req.url).searchParams.get("half"));
  if (user?.role !== "admin") return new Response("Not found", { status: 404 });
  // Each time is written down as somebody taking the list, so a link on another site must not be able to do it for them.
  if (fromElsewhere(req)) return new Response("Open this from the staff pages.", { status: 403 });
  if (!period.success) return new Response("Choose half a year.", { status: 400 });
  const csv = asCsv(await paidPerQuarter(period.data));
  await db.insert(schema.auditLog).values({ actorUserId: user.id, action: "earnings.downloaded", target: period.data });
  // The mark at the front tells Excel that the letters are UTF-8.
  return new Response(`\ufeff${csv}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="earnings-${period.data}.csv"`, "cache-control": "no-store" } });
}
