"use client";

import Link from "@/ui/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/cx";

export const LINKS = [
  { href: "/designs", label: "Explore designs" },
  { href: "/printers", label: "Find a printer" },
  { href: "/designers", label: "Find a designer" },
  { href: "/how-it-works", label: "How it works" },
];
export const WORK = [
  { href: "/sell", label: "Sell printing services" },
  { href: "/offer-design", label: "Offer design services" },
];

export const NavLinks = ({ items, className }: { items: typeof LINKS; className?: string }) => <PlainLinks items={items} className={className} path={usePathname()} />;
/** Marks no page as open, for the moment before the address is known. */
export function PlainLinks({ items, path = "", className }: { items: typeof LINKS; path?: string; className?: string }) {
  return items.map((l) => (
    <Link key={l.href} href={l.href} aria-current={path === l.href || path.startsWith(`${l.href}/`) ? "page" : undefined} className={cx("border-b-[3px] border-transparent py-1 whitespace-nowrap hover:border-ink aria-[current]:border-ink", className)}>{l.label}</Link>
  ));
}

export function Menu({ signedIn }: { signedIn: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) box.current?.showModal(); else box.current?.close(); }, [open]);
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="btn-quiet min-h-11 px-1 text-sm font-bold no-underline! xl:hidden" aria-haspopup="dialog" onClick={() => setOpen(true)}>Menu</button>
      <dialog ref={box} onClose={close} aria-label="Menu" className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-paper p-0 text-ink backdrop:bg-ink/50 sm:left-auto sm:w-96" onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).closest("a")) close(); }}>
        <div className="flex min-h-full flex-col px-5 pt-4 pb-10">
          <button type="button" onClick={close} className="btn btn-sm btn-plain self-end">Close</button>
          <nav aria-label="All pages" className="mt-4 grid">
            {[...LINKS, ...WORK].map((l) => <Link key={l.href} href={l.href} className="border-b border-line py-4 text-xl font-extrabold tracking-tight">{l.label}</Link>)}
          </nav>
          <div className="mt-6 grid gap-1 text-base" >{signedIn}</div>
        </div>
      </dialog>
    </>
  );
}
