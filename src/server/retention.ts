import { sql } from "drizzle-orm";
import { POLICY } from "../config";
import { db } from "./db";
import { enqueue } from "./jobs/queue";

/**
 * Once a day, deletes what we no longer have a reason to keep. The privacy page describes exactly this, so change both together.
 * Rows go first, in one transaction. The stored bytes go from jobs queued in that same transaction, so a crash can never leave
 * a file that is still needed without its contents, or lose track of one we promised to delete.
 */
export async function forgetUnused(now = new Date()): Promise<{ checkouts: number; briefs: number; quotes: number; files: number }> {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000), old = daysAgo(POLICY.keepUnusedDays);
  return db.transaction(async (tx) => {
    // Payment pages nobody finished. They hold a name, an email and an address.
    const { rows: carts } = await tx.execute<{ id: string }>(sql`
      select c.id from checkouts c where c.status = 'expired' and c.updated_at < ${old}
        and not exists (select 1 from orders o where o.checkout_id = c.id and o.placed_at is not null)
        and not exists (select 1 from payments p where p.checkout_id = c.id and p.status in ('succeeded', 'partially_refunded', 'refunded'))
      limit 1000 for update of c skip locked`);
    const ids = sql.join(carts.map((c) => sql`${c.id}::uuid`), sql`, `);
    if (carts.length) {
      await tx.execute(sql`delete from payments where checkout_id in (${ids})`);
      await tx.execute(sql`delete from orders where checkout_id in (${ids})`);
      await tx.execute(sql`delete from checkouts where id in (${ids})`);
    }
    // Briefs nobody was hired for, with the words and photos in them. Backing out of paying leaves a project that never began.
    const { rows: briefs } = await tx.execute<{ id: string }>(sql`
      select r.id from design_requests r
      where greatest(r.updated_at, (select max(i.created_at) from request_invites i where i.request_id = r.id), (select max(p.updated_at) from proposals p where p.request_id = r.id), (select max(t.last_message_at) from threads t where t.request_id = r.id)) < ${old}
        and not exists (select 1 from projects p where p.request_id = r.id and (p.stage <> 'awaiting_payment' or exists (select 1 from orders o where o.project_id = p.id)))
      limit 1000 for update of r skip locked`);
    if (briefs.length) {
      const gone = sql.join(briefs.map((b) => sql`${b.id}::uuid`), sql`, `);
      await tx.execute(sql`delete from projects where request_id in (${gone})`);
      await tx.execute(sql`delete from design_requests where id in (${gone})`);
    }
    // What somebody without an account kept for later. Their browser has forgotten who they are by then.
    await tx.execute(sql`delete from saved_items where user_id is null and created_at < ${daysAgo(POLICY.keepStepsDays)}`);
    // Prices nobody acted on, with the suburb they were for.
    const { rowCount: quotes } = await tx.execute(sql`delete from quotes q where q.updated_at < ${old} and not exists (select 1 from orders o where o.quote_id = q.id)`);

    // Uploads nothing points at. Reading a file and slicing it make more files, which go with it.
    let files = 0;
    for (const spare of [
      // Nobody's any more, because they closed their account or deleted it. A day, so that nothing goes that is only just arriving.
      sql`f.purpose <> 'derived' and (f.created_at < ${old} or (f.owner_id is null and f.visitor_id is null and f.created_at < ${daysAgo(1)}))`,
      // A mesh stays while a kept quote, job or identical design was priced from it.
      sql`f.purpose = 'derived' and f.created_at < ${daysAgo(1)}
        and not exists (select 1 from model_analyses a where a.mesh_file_id = f.id)
        and not exists (select 1 from slices s where s.mesh_file_id = f.id and (exists (select 1 from quotes q where q.slice_id = s.id) or exists (select 1 from assignments x where x.slice_id = s.id) or exists (select 1 from files t join model_analyses a on a.mesh_file_id = t.id where t.sha256 = s.mesh_sha256)))
        and not exists (select 1 from slices s where s.project_file_id = f.id)`,
      // Deleting a mesh drops its slicer runs, which frees the print projects they made.
      sql`f.purpose = 'derived' and f.created_at < ${daysAgo(1)} and f.filename = 'print-job.3mf' and not exists (select 1 from slices s where s.project_file_id = f.id)`,
    ]) {
      const { rows } = await tx.execute<{ storage_key: string }>(sql`
        delete from files f where ${spare}
          and not exists (select 1 from quotes where model_file_id = f.id)
          and not exists (select 1 from designs where model_file_id = f.id or image_file_id = f.id)
          and not exists (select 1 from design_request_files where file_id = f.id)
          and not exists (select 1 from message_files where file_id = f.id)
          and not exists (select 1 from project_deliveries where file_id = f.id)
          and not exists (select 1 from projects where approved_file_id = f.id)
          and not exists (select 1 from portfolio_items where image_file_id = f.id)
          and not exists (select 1 from files c where c.resized_from = f.id)
        returning f.storage_key`);
      for (const r of rows) await enqueue(tx, "storage.remove", { key: r.storage_key }, { maxAttempts: 10, background: true });
      files += rows.length;
    }

    // A school address that was never confirmed, or whose year ran out long enough ago that nobody is coming back to it.
    await tx.execute(sql`update designers set course = null, school = null, school_email = null, school_confirmed_at = null
      where (school_confirmed_at is null and school_email is not null and updated_at < ${old}) or school_confirmed_at < ${daysAgo(POLICY.studentDays + POLICY.keepUnusedDays)}`);

    // What an email said is only needed while someone might ask about it. That it was sent stays on record.
    await tx.execute(sql`update emails set html = '', text_body = ${`Removed after ${POLICY.keepEmailDays} days.`} where html <> '' and created_at < ${daysAgo(POLICY.keepEmailDays)}`);
    await tx.execute(sql`delete from webhook_events where processed_at < ${daysAgo(POLICY.keepUnusedDays)}`);
    await tx.execute(sql`delete from funnel_events where created_at < ${daysAgo(POLICY.keepStepsDays)}`);
    await tx.execute(sql`delete from sessions where expires_at < ${now}`);
    await tx.execute(sql`delete from verifications where expires_at < ${now}`);
    await tx.execute(sql`delete from rate_limits where last_request < ${daysAgo(2).getTime()}`);
    return { checkouts: carts.length, briefs: briefs.length, quotes: quotes ?? 0, files };
  });
}
