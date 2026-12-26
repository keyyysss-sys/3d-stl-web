"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cx } from "@/lib/cx";

/** Tabs on the mat. The open one is paper, and joins the page below it. */
export function WorkTabs({ label, items }: { label: string; items: { href: string; label: string; n?: number }[] }) {
  const path = usePathname(), box = useRef<HTMLElement>(null);
  const at = items.filter((i) => path === i.href || path.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Watching the size also catches the moment the strip appears, because it can still be hidden while the page streams in.
    const watch = new ResizeObserver(() => {
      const tab = el.querySelector<HTMLElement>("[aria-current]");
      if (tab) el.scrollLeft = tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [at]);
  return (
    <nav ref={box} aria-label={label} className="relative -mx-[clamp(1rem,4vw,3rem)] flex overflow-x-auto px-[clamp(1rem,4vw,3rem)] [scrollbar-width:none]">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.href === at ? "page" : undefined} className={cx("flex min-h-12 shrink-0 items-center gap-2 rounded-t-control px-4 text-sm font-bold whitespace-nowrap", i.href === at ? "bg-paper text-ink" : "bg-mat hover:underline")}>
          {i.label}{!!i.n && <span className={cx("figures grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs", i.href === at ? "bg-ink text-paper" : "bg-paper text-ink")}>{i.n}<span className="sr-only"> waiting</span></span>}
        </Link>
      ))}
    </nav>
  );
}
