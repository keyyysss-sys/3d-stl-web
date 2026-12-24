import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { date } from "@/lib/format";
import { findPeople, PEOPLE_VIEWS } from "@/server/admin/desk";
import { requireStaff } from "@/server/auth/viewer";
import { DemoTag } from "@/ui/bits";
import { one } from "@/ui/searched";
import { Find, None, pageOf, Pages, ProviderStatus, Table, Title, viewOf, Views } from "../parts";

export const metadata: Metadata = { title: "People" };
export default function Page(p: PageProps<"/admin/people">) {
  return <Suspense fallback={<div className="hold mt-10 h-[70vh]" />}><People {...p} /></Suspense>;
}

async function People({ searchParams }: PageProps<"/admin/people">) {
  await requireStaff();
  const s = await searchParams, view = viewOf(PEOPLE_VIEWS, one(s.show), "all"), q = one(s.q, 80), page = pageOf(one(s.page));
  const { rows, more } = await findPeople({ view, q, page });
  return (
    <>
      <Title aside={<Find base="/admin/people" q={q} label="Name, email, shop or suburb" show={view} />}>People</Title>
      <Views label="People to show" base="/admin/people" views={PEOPLE_VIEWS} at={view} keep={{ q }} />
      {rows.length ? (
        <Table label="People" min="min-w-[44rem]">
          <thead><tr><th>Name</th><th>Maker</th><th>Designer</th><th>Joined</th><th className="text-right!">Orders</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td><span className="flex flex-wrap items-center gap-2"><Link href={`/admin/people/${u.id}`} className="link font-bold">{u.name}</Link>{u.isDemo && <DemoTag />}</span><span className="block text-ash">{u.email}{!u.confirmed && ", not confirmed"}</span>{u.role !== "member" && <span className="block font-bold">{u.role === "admin" ? "Administrator" : "Support"}</span>}</td>
                <td>{u.maker ? <>{u.maker}<span className="mt-1 block"><ProviderStatus status={u.makerStatus!} paused={!!u.makerPaused} /></span></> : <span className="text-ash">No</span>}</td>
                <td>{u.designer ? <>{u.designer}<span className="mt-1 block"><ProviderStatus status={u.designerStatus!} paused={!!u.designerPaused} /></span></> : <span className="text-ash">No</span>}</td>
                <td className="figures whitespace-nowrap">{date(u.at)}</td><td className="figures text-right">{u.orders}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : <None>{q ? "Nobody matches that. Guests have no account, so look for their email under Orders." : "Nobody here yet."}</None>}
      <Pages page={page} more={more} to={(n) => `/admin/people?${new URLSearchParams({ show: view, ...(q && { q }), page: String(n) })}`} />
    </>
  );
}
