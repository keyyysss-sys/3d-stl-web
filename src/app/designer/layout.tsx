import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { requireUser } from "@/server/auth/viewer";
import { briefsWaiting } from "@/server/requests/designer-view";
import { designerForUser } from "@/server/requests/service";
import { BarHold } from "@/ui/hold";
import { Taking, WorkBar } from "@/ui/work-bar";
import { PauseStudio } from "./controls";

export const metadata: Metadata = { title: { default: "Your studio", template: "%s | Your studio" }, robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return <><Suspense fallback={<BarHold tabs={3} />}><Bar /></Suspense><div className="wrap pb-24">{children}</div></>;
}

async function Bar() {
  const d = await designerForUser((await requireUser("/designer")).userId);
  if (!d) redirect("/offer-design");
  const n = await briefsWaiting(d.id), live = d.status === "active", open = live && !d.pausedAt;
  return (
    <WorkBar
      label="Your studio" person mat={d.mat} name={open ? <Link href={`/designers/${d.slug}`} className="hover:underline">{d.displayName}</Link> : d.displayName} isDemo={d.isDemo}
      state={<Taking open={open}>{open ? "Taking briefs" : live ? "Paused" : d.status === "pending_review" ? "Being checked" : d.status === "suspended" ? "Suspended" : "Not live yet"}</Taking>}
      action={live && <PauseStudio paused={!!d.pausedAt} />}
      tabs={[{ href: "/designer", label: "Briefs and projects", n }, { href: "/designer/profile", label: "Your page" }, { href: "/designer/payouts", label: "Earnings" }]}
    />
  );
}
