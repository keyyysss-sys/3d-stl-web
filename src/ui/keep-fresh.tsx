"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

/** Somebody is part way through writing something in a form. */
const writing = () => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("main input, main textarea")].some((x) => x.offsetParent && x.value !== x.defaultValue);

/**
 * Reloads the page's data every so often while someone is looking at it. When that request fails, and after a release,
 * Next loads the whole page instead. That would wipe what people are writing, or leave them on their browser's own
 * error page, so this waits for them to finish and first sees whether the site answers.
 */
export function KeepFresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  useEffect(() => {
    const free = () => !busy && document.visibilityState === "visible" && !writing();
    const look = async () => {
      if (free() && (await fetch("/api/health", { cache: "no-store" }).catch(() => null))?.ok && free()) start(() => router.refresh());
    };
    const t = setInterval(look, seconds * 1000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", look); };
  }, [router, seconds, busy]);
  return null;
}
