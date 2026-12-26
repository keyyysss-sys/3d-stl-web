import type { Metadata } from "next";
import Link from "next/link";
import { EmptyMat } from "@/ui/empty-mat";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <EmptyMat title="There is nothing here">
      <p className="prose text-xl">The address may have a typing mistake, or what was here has been taken down. You could start from one of these.</p>
      <ul className="mt-8 flex flex-wrap gap-x-8 gap-y-3 font-bold">
        <li><Link href="/designs" className="link">Find something to print</Link></li>
        <li><Link href="/upload" className="link">Upload a 3D file</Link></li>
        <li><Link href="/brief" className="link">Get something designed</Link></li>
        <li><Link href="/account" className="link">See your orders</Link></li>
      </ul>
    </EmptyMat>
  );
}
