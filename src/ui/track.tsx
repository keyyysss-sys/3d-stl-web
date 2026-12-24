"use client";

import { useEffect } from "react";
import type { FunnelEvent, Journey } from "@/server/track";

/** Counts one step of a journey against an anonymous browser id. No words, names or addresses are sent. */
export function Track({ event, journey = "none" }: { event: FunnelEvent; journey?: Journey }) {
  useEffect(() => {
    fetch("/api/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event, journey }), keepalive: true }).catch(() => {});
  }, [event, journey]);
  return null;
}
