import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "@/ui/link";
import { Suspense } from "react";
import { BRAND } from "@/config";
import { readSchoolLink } from "@/server/people/students";
import { Gate } from "@/ui/gate";
import { one } from "@/ui/searched";
import { ConfirmSchool } from "./confirm";

export const metadata: Metadata = { title: "Confirm where you study", referrer: "no-referrer", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/verify/school">) {
  return <Gate title="Confirm where you study"><Suspense fallback={<div className="hold mt-6 h-24" />}><Confirm params={searchParams} /></Suspense></Gate>;
}

async function Confirm({ params }: { params: PageProps<"/verify/school">["searchParams"] }) {
  const token = one((await params).token, 200) ?? "";
  await io(); // Whether a link has run out depends on the clock.
  const link = await readSchoolLink(token);
  if (!link) return <p className="mt-3">This link no longer works. Links last a week, and stop when you give a different address. Ask for a new one from <Link className="link" href="/designer/profile">your designer page</Link>.</p>;
  if (link.done) return <><p className="mt-3">Done. {link.name} is listed as a student.</p><p className="mt-6"><Link className="btn btn-plain" href="/designers">See the designers</Link></p></>;
  return (
    <>
      <p className="mt-3">Customers on {BRAND.name} will see <b>{link.name}</b> as a student: <b>{link.course}</b>, <b>{link.school}</b>, with a confirmed address at {link.domain}.</p>
      <p className="mt-3">Only press this if that is you and you study there now.</p>
      <ConfirmSchool token={token} />
    </>
  );
}
