import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Gate } from "@/ui/gate";
import { one } from "@/ui/searched";
import { ConfirmForm } from "./confirm";

export const metadata: Metadata = { title: "Confirm your email", referrer: "no-referrer", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/verify">) {
  return <Gate title="Confirm your email"><Suspense fallback={<div className="hold mt-6 h-24" />}><Confirm params={searchParams} /></Suspense></Gate>;
}

async function Confirm({ params }: { params: PageProps<"/verify">["searchParams"] }) {
  const token = one((await params).token, 2000);
  return token ? <ConfirmForm token={token} /> : <p className="mt-3">This link is missing a piece. Sign in and ask for a new one from <Link className="link" href="/account">your account</Link>.</p>;
}
