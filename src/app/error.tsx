"use client";
import Link from "next/link";
import { EmptyMat } from "@/ui/empty-mat";

/** Server messages never reach the browser. The code matches the full error in the server's log. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const code = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <EmptyMat broken title="Something broke on our side">
      <p className="prose text-xl">It was not anything you did. Trying again often works.</p>
      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3"><button type="button" className="btn btn-go" onClick={retry}>Try again</button><Link href="/" className="link font-bold">Go to the home page</Link></div>
      {code && <p className="mt-8 text-sm text-ash">If you tell us about this, please mention error {code}.</p>}
    </EmptyMat>
  );
}
