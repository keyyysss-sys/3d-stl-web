import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense, type ReactNode } from "react";
import { workload, type WorkKind } from "@/server/admin/queries";
import { requireStaff } from "@/server/auth/viewer";
import { BarHold } from "@/ui/hold";
import { WorkBar } from "@/ui/work-bar";

export const metadata: Metadata = { title: { default: "Staff tools", template: "%s | Staff tools" }, robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return <><Suspense fallback={<BarHold mat="black" tabs={8} />}><Bar /></Suspense><div className="wrap pb-24">{children}</div></>;
}

async function Bar() {
  const { user } = await requireStaff();
  const work = await workload(), n = (...kinds: WorkKind[]) => work.filter((w) => kinds.includes(w.kind)).reduce((t, w) => t + w.n, 0);
  return (
    <WorkBar
      label="Staff tools" name="Staff tools" mat="black"
      action={<p className="text-sm">{user.name}, {user.role === "admin" ? "administrator" : "support"}. <Link href="/account" className="link font-bold">Your account</Link></p>}
      tabs={[
        { href: "/admin", label: "To do" }, { href: "/admin/orders", label: "Orders", n: n("late", "stuck", "old") }, { href: "/admin/money", label: "Money", n: n("disputes", "refunds", "transfers", "takebacks", "payouts") },
        { href: "/admin/checks", label: "New makers and designers", n: n("makers", "printers", "designers") }, { href: "/admin/designs", label: "Designs", n: n("designs") }, { href: "/admin/reports", label: "Reviews and reports", n: n("held", "reports") },
        { href: "/admin/people", label: "People" }, { href: "/admin/system", label: "Email and system", n: n("worker", "jobs", "emails") },
      ]}
    />
  );
}
