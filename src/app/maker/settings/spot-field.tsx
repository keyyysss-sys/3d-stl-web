"use client";

import { useState } from "react";
import { km } from "@/lib/format";

/** A device that is less sure than this knows the neighbourhood, not the house. */
const SURE_METRES = 250;

/** Lets a maker's own device say where the printer is. Posts nothing unless it was touched. */
export function SpotField({ exact }: { exact: boolean }) {
  const [spot, setSpot] = useState<string>(), [note, setNote] = useState("");
  const isExact = spot === undefined ? exact : spot !== "none";
  const here = () => {
    setNote("Finding where you are");
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      if (c.accuracy > SURE_METRES) return setNote(`Your device only knows where you are to within ${c.accuracy < 1500 ? `${Math.round(c.accuracy / 50) * 50} metres` : km(c.accuracy / 1000)}. Try it on a phone, or leave it.`);
      setSpot(`${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`);
      setNote("Got it. Save to keep it.");
    }, () => setNote("Your browser did not share a location. You can leave this."), { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 });
  };
  return (
    <div>
      <p className="text-sm"><b>Distances start from {isExact ? "the spot your device gave us" : "the middle of your suburb"}.</b>{!isExact && " Are you at your printer now? Your device can give us the exact spot. Customers never see it."}</p>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <button type="button" className="link" onClick={here}>{isExact ? "Set it again from here" : "Use where I am now"}</button>
        {isExact && <button type="button" className="link" onClick={() => { setSpot("none"); setNote(""); }}>Go back to the suburb</button>}
      </div>
      {note && <p role="status" className="mt-2 text-sm text-ash">{note}</p>}
      {spot !== undefined && <input type="hidden" name="spot" value={spot} />}
    </div>
  );
}
