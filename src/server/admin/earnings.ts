import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";

/** Half a year, the way the tax office wants it: "2026-1" is January to June, "2026-2" is July to December. */
export const half = z.string().regex(/^20\d\d-[12]$/, "Choose half a year.");

/** The last few halves, newest first. The one we are in is there too, but it is not complete yet. */
export function halves(now = new Date(), n = 4): { value: string; label: string }[] {
  const here = new Date(now.toLocaleString("en-US", { timeZone: "Australia/Sydney" })), out = [];
  for (let y = here.getFullYear(), h = here.getMonth() < 6 ? 1 : 2; out.length < n; h === 1 ? (y--, h = 2) : (h = 1)) out.push({ value: `${y}-${h}`, label: h === 1 ? `January to June ${y}` : `July to December ${y}` });
  return out;
}

type Row = { does: string; quarter: string; payments: number; gross: number; fee: number; name: string; business: string; abn: string; email: string; street: string; suburb: string; state: string; postcode: string; stripe: string };

/**
 * What each maker and designer earned, per quarter in which we paid them. Gross is everything the customers paid for their work, with
 * GST, postage and our fee in it and refunds taken out. Date of birth and bank account are not here, because only Stripe has those.
 */
export async function paidPerQuarter(period: string): Promise<Row[]> {
  const [year, h] = period.split("-").map(Number), from = `${year}-${h === 1 ? "01" : "07"}-01`, to = h === 1 ? `${year}-07-01` : `${year + 1}-01-01`;
  const { rows } = await db.execute<Row>(sql`
    with paid as (
      select t.payee_user_id as who, case o.kind when 'design' then 'Design work' else 'Printing' end as does, to_char(date_trunc('quarter', t.paid_at at time zone 'Australia/Sydney'), 'YYYY "Q"Q') as quarter,
        count(*)::int as payments, sum(t.amount_cents + t.commission_cents)::int as gross, sum(t.commission_cents)::int as fee
      from transfers t join orders o on o.id = t.order_id
      where t.status = 'paid' and t.provider = 'stripe' and t.amount_cents > 0 and t.paid_at >= ${from}::timestamp at time zone 'Australia/Sydney' and t.paid_at < ${to}::timestamp at time zone 'Australia/Sydney'
      group by 1, 2, 3)
    select p.does, p.quarter, p.payments, p.gross, p.fee, u.name, coalesce(m.display_name, d.company, d.display_name, '') as business, coalesce(m.abn, '') as abn, u.email,
      coalesce(m.address_line1, '') as street, coalesce(m.suburb, d.suburb, '') as suburb, coalesce(m.state, d.state)::text as state, coalesce(m.postcode, d.postcode, '') as postcode, coalesce(a.provider_account_id, '') as stripe
    from paid p join users u on u.id = p.who
      left join makers m on m.user_id = u.id and p.does = 'Printing' left join designers d on d.user_id = u.id and p.does = 'Design work' left join payout_accounts a on a.user_id = u.id
    order by p.does, business, u.id, p.quarter`);
  return rows;
}

const HEAD: [keyof Row, string][] = [
  ["does", "Paid for"], ["quarter", "Quarter"], ["payments", "Payments"], ["gross", "Gross with GST and our fee (AUD)"], ["fee", "Our fee (AUD)"], ["name", "Name"], ["business", "Name on the site"], ["abn", "ABN"],
  ["email", "Email"], ["street", "Street"], ["suburb", "Suburb"], ["state", "State"], ["postcode", "Postcode"], ["stripe", "Stripe account"],
];
/** People choose their own names. One that starts like a formula would run as one when somebody opens the file, also behind a space and in the wide letters of other keyboards. */
const cell = (v: unknown) => `"${String(v ?? "").replace(/^(?=[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠])|^(?=[\t\r\n])/u, "'").replaceAll('"', '""')}"`;
export const asCsv = (rows: Row[]) => [HEAD.map(([, h]) => cell(h)), ...rows.map((r) => HEAD.map(([k]) => cell(k === "gross" || k === "fee" ? (r[k] / 100).toFixed(2) : r[k])))].map((r) => r.join(",")).join("\r\n") + "\r\n";
