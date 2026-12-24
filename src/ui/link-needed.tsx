import Link from "next/link";

/** Says how to get in without confirming whether the order exists. */
export function LinkNeeded({ what, back, signedIn }: { what: "order" | "brief"; back: string; signedIn: boolean }) {
  return (
    <div className="wrap max-w-3xl py-16 md:py-24">
      <h1 className="text-3xl">We cannot open that {what} here</h1>
      <p className="prose mt-5">To keep addresses private, {what === "order" ? "an order" : "a brief"} opens only from the link in your email, in the browser you used, or in the account it belongs to.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        {signedIn ? <Link href="/account" className="btn btn-plain">See your account</Link> : <Link href={`/sign-in?next=${encodeURIComponent(back)}`} className="btn btn-plain">Sign in</Link>}
      </div>
    </div>
  );
}
