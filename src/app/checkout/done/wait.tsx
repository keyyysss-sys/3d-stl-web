"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Working } from "@/ui/bits";

/** Coming back from the payment page proves nothing. We wait for the payment provider to tell us itself, and ask it when that takes long. */
export function WaitForPayment({ id, email }: { id: string; /** Where the order will be sent, if this site sends email. */ email: string | null }) {
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let stop = false, n = 0;
    const look = async () => {
      // After a few seconds without news, have the server ask the payment provider instead of waiting to be told.
      const r = await fetch(`/api/checkouts/${id}${n === 4 || n % 12 === 11 ? "?ask" : ""}`).catch(() => null);
      if (stop) return;
      if (r?.ok && ((await r.json()) as { status: string }).status !== "open") return router.refresh();
      if (++n > 12) setSlow(true);
      setTimeout(look, n < 12 ? 1200 : 5000);
    };
    look();
    return () => { stop = true; };
  }, [id, router]);
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl">Checking your payment</h1>
      <div className="mt-6"><Working>{slow ? `This is taking longer than usual. ${email ? `You can close this page: if the payment went through, we will send your order to ${email}.` : "If the payment went through, your order will be here when you open this page again."}` : "Waiting for the payment provider to confirm it. This usually takes a few seconds."}</Working></div>
    </div>
  );
}
