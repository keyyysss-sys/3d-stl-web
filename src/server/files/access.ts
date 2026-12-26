import { sql } from "drizzle-orm";
import { db } from "../db";
import { needsFilesOn, tokenMatches } from "../orders/core";
import { linkedQuotes } from "../quotes/service";
import { onOffer, openToAll } from "./listed";
import { getFile, ownsFile, type FileRow, type Viewer } from "./service";

/**
 * Decides who may open a file. The default is nobody. Each clause below is one reason someone
 * outside the uploader needs to see it, and nothing else opens it.
 */
export async function readableFile(viewer: Viewer, id: string): Promise<FileRow | null> {
  const file = await getFile(id);
  if (!file || file.status !== "stored") return null;
  return (await canRead(viewer, file)) ? file : null;
}

async function canRead(viewer: Viewer, file: FileRow): Promise<boolean> {
  if (viewer.staff || ownsFile(file, viewer) || (await openToAll(file.id))) return true;

  // A normalised mesh is as private as the upload it was made from.
  const { rows: [origin] } = await db.execute<{ file_id: string }>(sql`select file_id from model_analyses where mesh_file_id = ${file.id} and file_id <> ${file.id}`);
  if (origin) {
    const source = await getFile(origin.file_id);
    if (source && (await canRead(viewer, source))) return true;
  }

  const u = viewer.userId;
  if (u) {
    const { rows: [mine] } = await db.execute(sql`
      -- a maker who has been offered this part, or is working on it
      select 1 from assignments a join makers m on m.id = a.maker_id and m.user_id = ${u} join orders o on o.id = a.order_id join quotes q on q.id = o.quote_id left join slices s on s.id = a.slice_id
        where (q.model_file_id = ${file.id} or s.project_file_id = ${file.id})
          and ((a.status = 'offered' and o.status = 'finding_maker') or (a.status in ('accepted', 'fulfilled') and o.maker_id = m.id and ${needsFilesOn("o")}))
      union all
      -- a maker asked to price it by hand, until the customer picks a price or stops looking
      select 1 from manual_quotes mq join quotes q on q.id = mq.quote_id join printers p on p.id = mq.printer_id join makers m on m.id = p.maker_id
        where m.user_id = ${u} and m.status = 'active' and mq.declined_at is null and q.status = 'manual_requested' and q.expires_at > now() and q.model_file_id = ${file.id} and ${onOffer(sql`q.design_id`)}
      union all
      -- a designer the customer sent the brief to, until they hire one, and that one while they work on it
      select 1 from design_request_files rf join design_requests r on r.id = rf.request_id join request_invites i on i.request_id = rf.request_id join designers d on d.id = i.designer_id
        where rf.file_id = ${file.id} and d.user_id = ${u} and i.declined_at is null
          and ((r.status = 'open' and d.status = 'active') or exists (select 1 from projects p join orders o on o.project_id = p.id and o.kind = 'design' where p.request_id = r.id and p.designer_id = d.id and ${needsFilesOn("o")}))
      union all
      -- somebody who ordered a print of their own file
      select 1 from orders o join quotes q on q.id = o.quote_id where q.model_file_id = ${file.id} and q.design_id is null and o.user_id = ${u}
      union all
      -- somebody whose brief it is, also when they sent it before they had an account
      select 1 from design_request_files rf join design_requests r on r.id = rf.request_id where rf.file_id = ${file.id} and r.user_id = ${u}
      union all
      -- either side of a design project
      select 1 from project_deliveries pd join projects p on p.id = pd.project_id join design_requests r on r.id = p.request_id join designers d on d.id = p.designer_id
        where pd.file_id = ${file.id} and (r.user_id = ${u} or d.user_id = ${u})
      union all
      -- either side of a conversation
      select 1 from message_files mf join messages msg on msg.id = mf.message_id join threads t on t.id = msg.thread_id left join orders o on o.id = t.order_id left join design_requests r on r.id = t.request_id
        left join makers m on m.id = t.maker_id left join designers d on d.id = t.designer_id
        where mf.file_id = ${file.id} and ${u} in (o.user_id, r.user_id, m.user_id, d.user_id)
      limit 1`);
    if (mine) return true;
  }

  // A price somebody is looking at. Only their own upload, their own project or an order of theirs can start one, apart from
  // listed designs, whose files have their own rule above.
  const { rows: [priced] } = await db.execute(sql`select 1 from quotes q where q.model_file_id = ${file.id} and q.design_id is null and (q.visitor_id = ${viewer.visitorId ?? null} or q.user_id = ${u ?? null}::uuid or q.id::text in (select jsonb_array_elements_text(${JSON.stringify(linkedQuotes(viewer))}::jsonb))) limit 1`);
  if (priced) return true;

  // Customers without an account: files on their own order, brief, project or conversation, by browser or by emailed link.
  const { rows: subjects } = await db.execute<{ code: string; visitor_id: string; access_token_hash: string }>(sql`
    select o.code, o.visitor_id, o.access_token_hash from orders o join quotes q on q.id = o.quote_id where q.model_file_id = ${file.id} and q.design_id is null
    union all
    select r.code, r.visitor_id, r.access_token_hash from project_deliveries pd join projects p on p.id = pd.project_id join design_requests r on r.id = p.request_id where pd.file_id = ${file.id}
    union all
    select r.code, r.visitor_id, r.access_token_hash from design_request_files rf join design_requests r on r.id = rf.request_id where rf.file_id = ${file.id}
    union all
    select coalesce(o.code, r.code), coalesce(o.visitor_id, r.visitor_id), coalesce(o.access_token_hash, r.access_token_hash) from message_files mf join messages msg on msg.id = mf.message_id join threads t on t.id = msg.thread_id
      left join orders o on o.id = t.order_id left join design_requests r on r.id = t.request_id where mf.file_id = ${file.id}`);
  return subjects.some((s) => (!!viewer.visitorId && s.visitor_id === viewer.visitorId) || (!!viewer.orderKeys?.[s.code] && tokenMatches({ accessTokenHash: s.access_token_hash }, viewer.orderKeys[s.code])));
}
