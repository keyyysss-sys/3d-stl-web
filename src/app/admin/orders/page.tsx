import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense } from "react";
import { date, day, money } from "@/lib/format";
import { findOrders, ORDER_VIEWS } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { Status } from "@/ui/bits";
import { one } from "@/ui/searched";
import { Find, None, OrderStatusTag, pageOf, Pages, Table, Title, viewOf, Views } from "../parts";

export const metadata: Metadata = { title: "Orders" };
export default function Page(p: PageProps<"/admin/orders">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><Orders {...p} /></Suspense>;
}

const EMPTY = { open: "No orders are open.", late: "Nothing is late.", stuck: "Every paid order has a maker.", problem: "Nobody has reported a problem.", old: "Nothing has been open for that long.", done: "Nothing has finished yet.", all: "No orders yet." } as const;

async function Orders({ searchParams }: PageProps<"/admin/orders">) {
  await requireStaff();
  const s = await searchParams, view = viewOf(ORDER_VIEWS, one(s.show), "open"), q = one(s.q, 80), page = pageOf(one(s.page));
  const { rows, more } = await findOrders({ view, q, page });
  return (
    <>
      <Title aside={<Find base="/admin/orders" q={q} label="Code, name, email or maker" show={view} />}>Orders</Title>
      {q ? <p className="mb-4 text-sm">Every order that matches “{q}”, paid or not. <Link className="link" href={`/admin/orders?show=${view}`}>Clear the search</Link></p> : <Views label="Orders to show" base="/admin/orders" views={ORDER_VIEWS} at={view} />}
      {rows.length ? (
        <Table label="Orders" min="min-w-[44rem]">
          <thead><tr><th>Order</th><th>Status</th><th>Customer</th><th>Made by</th><th>Placed</th><th className="text-right!">Paid</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.code}>
                <td><Link href={`/admin/orders/${o.code}`} className="link font-bold">{o.title}</Link><span className="figures block text-ash">{o.code}{o.kind === "design" && ", design work"}</span></td>
                <td><OrderStatusTag status={o.status} late={o.late} />{o.problem && <span className="mt-1.5 block"><Status tone="problem">Problem</Status></span>}{o.dispatchBy && ["accepted", "printing", "finding_maker"].includes(o.status) && <span className="mt-1 block text-ash">Due {day(o.dispatchBy)}</span>}</td>
                <td>{o.customer}<span className="block text-ash">{o.email}</span></td>
                <td>{o.who ?? <span className="text-ash">{["cancelled", "refunded"].includes(o.status) ? "Nobody" : "Nobody yet"}</span>}</td>
                <td className="figures whitespace-nowrap">{o.placedAt ? date(o.placedAt) : <span className="text-ash">Not paid</span>}</td>
                <td className="figures text-right">{money(o.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : <None>{q ? "No order matches that." : EMPTY[view]}</None>}
      <Pages page={page} more={more} to={(n) => `/admin/orders?${new URLSearchParams({ show: view, ...(q && { q }), page: String(n) })}`} />
    </>
  );
}
