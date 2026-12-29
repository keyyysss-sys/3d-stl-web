"use client";

import { useEffect } from "react";
import type { FunnelEvent, Journey } from "@/server/track";

/** This visit's number. It is made up here, kept nowhere, and gone with the page, so nobody can be known again by it. */
let visit = "", waiting: { event: FunnelEvent; journey: Journey }[] = [];
const seen = new Set<string>();

/** One message for a whole visit, sent when the page goes out of sight. Nothing on the page ever waits for it. */
function send() {
  if (!waiting.length) return;
  navigator.sendBeacon("/api/track", new Blob([JSON.stringify({ visit, steps: waiting })], { type: "application/json" }));
  waiting = [];
}

/** Counts one step of a journey. No words, names or addresses are sent, and nothing at all for people whose browser asks not to be tracked. */
export function Track({ event, journey = "none" }: { event: FunnelEvent; journey?: Journey }) {
  useEffect(() => {
    const step = `${event} ${journey}`, asked = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (seen.has(step) || asked.globalPrivacyControl || asked.doNotTrack === "1") return;
    if (!visit) {
      visit = crypto.randomUUID?.() ?? "";
      if (!visit) return;
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") send(); });
      addEventListener("pagehide", send);
    }
    seen.add(step);
    waiting.push({ event, journey });
  }, [event, journey]);
  return null;
}
