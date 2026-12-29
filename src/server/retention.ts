import { sql } from "drizzle-orm";
import { POLICY } from "../config";
import { db, type Tx } from "./db";
import { enqueue } from "./jobs/queue";

/** Deletes in small steps until nothing is left. Each step is over in seconds, and stays done if a later one goes wrong. */
async function inSteps(step: (tx: Tx) => Promise<number>): Promise<number> {
  let all = 0;
  for (let n = await db.transaction(step); n; n = await db.transaction(step)) all += n;
  return all;
}
const oneOf = (rows: { id: string }[]) => sql.join(rows.map((r) => sql`${r.id}::uuid`), sql`, `);

/**
 * Once a day, deletes what we no longer have a reason to keep. The privacy page describes exactly this, so change both together.
 * Rows go first. The stored bytes go from jobs queued in the same step, so a crash can never leave a file that is still needed
 * without its contents, or lose track of one we promised to delete. `most` is how many go in one step.
 */
export async function forgetUnused(now = new Date(), most = 100): Promise<{ checkouts: number; briefs: number; quotes: number; files: number }> {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000), old = daysAgo(POLICY.keepUnusedDays);

  // Payment pages nobody finished. They hold a name, an email and an address.
  const checkouts = await inSteps(async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select c.id from checkouts c where c.status = 'expired' and c.updated_at < ${old}
        and not exists (select 1 from orders o where o.checkout_id = c.id and o.placed_at is not null)
        and not exists (select 1 from payments p where p.checkout_id = c.id and p.status in ('succeeded', 'partially_refunded', 'refunded'))
      limit ${most} for update of c skip locked`);
    if (rows.length) for (const t of [sql`payments where checkout_id`, sql`orders where checkout_id`, sql`checkouts where id`]) await tx.execute(sql`delete from ${t} in (${oneOf(rows)})`);
    return rows.length;
  });

  // Briefs nobody was hired for, with the words and photos in them. Backing out of paying leaves a project that never began.
  const briefs = await inSteps(async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select r.id from design_requests r
      where greatest(r.updated_at, (select max(i.created_at) from request_invites i where i.request_id = r.id), (select max(p.updated_at) from proposals p where p.request_id = r.id), (select max(t.last_message_at) from threads t where t.request_id = r.id)) < ${old}
        and not exists (select 1 from projects p where p.request_id = r.id and (p.stage <> 'awaiting_payment' or exists (select 1 from orders o where o.project_id = p.id)))
      limit ${most} for update of r skip locked`);
    if (rows.length) for (const t of [sql`projects where request_id`, sql`design_requests where id`]) await tx.execute(sql`delete from ${t} in (${oneOf(rows)})`);
    return rows.length;
  });

  // Prices nobody acted on, with the suburb they were for. For each one the database reads through all orders to be sure that none needs it.
  const quotes = await inSteps(async (tx) => (await tx.execute(sql`
    delete from quotes where id in (select q.id from quotes q where q.updated_at < ${old} and not exists (select 1 from orders o where o.quote_id = q.id) limit ${most} for update of q skip locked)`)).rowCount ?? 0);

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
  ]) files += await inSteps(async (tx) => {
    const { rows } = await tx.execute<{ storage_key: string }>(sql`
      delete from files where id in (select f.id from files f where ${spare}
        and not exists (select 1 from quotes where model_file_id = f.id)
        and not exists (select 1 from designs where model_file_id = f.id or image_file_id = f.id)
        and not exists (select 1 from design_request_files where file_id = f.id)
        and not exists (select 1 from message_files where file_id = f.id)
        and not exists (select 1 from project_deliveries where file_id = f.id)
        and not exists (select 1 from projects where approved_file_id = f.id)
        and not exists (select 1 from portfolio_items where image_file_id = f.id)
        and not exists (select 1 from files c where c.resized_from = f.id)
        limit ${most * 10} for update of f skip locked)
      returning storage_key`);
    for (const r of rows) await enqueue(tx, "storage.remove", { key: r.storage_key }, { maxAttempts: 10, background: true });
    return rows.length;
  });

  for (const rest of [
    // What somebody without an account kept for later. Their browser has forgotten who they are by then.
    sql`delete from saved_items where user_id is null and created_at < ${daysAgo(POLICY.keepStepsDays)}`,
    // A school address that was never confirmed, or whose year ran out long enough ago that nobody is coming back to it.
    sql`update designers set course = null, school = null, school_email = null, school_confirmed_at = null
      where (school_confirmed_at is null and school_email is not null and updated_at < ${old}) or school_confirmed_at < ${daysAgo(POLICY.studentDays + POLICY.keepUnusedDays)}`,
    // What an email said is only needed while someone might ask about it. That it was sent stays on record.
    sql`update emails set html = '', text_body = ${`Removed after ${POLICY.keepEmailDays} days.`} where html <> '' and created_at < ${daysAgo(POLICY.keepEmailDays)}`,
    sql`delete from webhook_events where processed_at < ${daysAgo(POLICY.keepUnusedDays)}`,
    sql`delete from funnel_events where created_at < ${daysAgo(POLICY.keepStepsDays)}`,
    sql`delete from sessions where expires_at < ${now}`,
    sql`delete from verifications where expires_at < ${now}`,
    sql`delete from rate_limits where last_request < ${daysAgo(2).getTime()}`,
  ]) await db.execute(rest);
  return { checkouts, briefs, quotes, files };
}
