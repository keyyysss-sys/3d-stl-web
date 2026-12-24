import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { requireUser } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { makerForUser } from "@/server/orders/core";
import { makerWaiting } from "@/server/orders/maker-view";
import { ShopSign, WorkBar } from "@/ui/work-bar";
import { PauseShop } from "./controls";

export const metadata: Metadata = { title: { default: "Your workshop", template: "%s | Your workshop" }, robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return <><Suspense fallback={<div className="h-36 border-b-2 border-ink bg-road" />}><Bar /></Suspense><div className="wrap pb-24">{children}</div></>;
}

async function Bar() {
  const { userId } = await requireUser("/maker");
  const m = await makerForUser(db, userId);
  if (!m) redirect("/sell");
  const n = await makerWaiting(m), live = m.status === "active", open = live && !m.pausedAt;
  return (
    <WorkBar
      label="Your workshop" name={live ? <Link href={`/printers/${m.slug}`} className="hover:underline">{m.displayName}</Link> : m.displayName} isDemo={m.isDemo}
      sign={<ShopSign open={open}>{open ? "Open for work" : live ? "Paused" : m.status === "pending_review" ? "Being checked" : m.status === "suspended" ? "Suspended" : "Not live yet"}</ShopSign>}
      action={live && <PauseShop paused={!!m.pausedAt} />}
      tabs={[{ href: "/maker", label: "Jobs", n: n.offers }, { href: "/maker/quotes", label: "Parts to price", n: n.quotes }, { href: "/maker/printers", label: "Printers" }, { href: "/maker/settings", label: "Profile and postage" }, { href: "/maker/payouts", label: "Earnings" }]}
    />
  );
}
