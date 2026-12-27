"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * The main area of a new page fades in, quickly. The page is already there and can be pressed: nothing waits for the fade.
 * That is why it is not a ViewTransition, which holds the old page still while the browser takes a picture of it.
 * Only a new path counts, so a search, a filter, a refresh and the first visit do not fade.
 */
export function PageFade() {
  const path = usePathname(), shown = useRef(path);
  useEffect(() => {
    // Back and forward go straight there. Phones that swipe back have already moved the page themselves.
    const back = () => { shown.current = location.pathname; };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useLayoutEffect(() => {
    if (shown.current === path) return;
    shown.current = path;
    // Next hears about it before the listener above does, and a page it still has is there at once.
    if (window.event?.type === "popstate") return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.getElementById("main")?.animate({ opacity: [0.3, 1] }, { duration: 150, easing: "ease-out" });
  }, [path]);
  return null;
}
