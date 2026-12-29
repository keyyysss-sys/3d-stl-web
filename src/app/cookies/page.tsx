import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { BRAND } from "@/config";
import { KEYS_COOKIE, PLACE_COOKIE, VISITOR_COOKIE } from "@/server/auth/cookies";
import { env } from "@/server/env";
import { PageHead } from "@/ui/bits";
import { DraftNotice } from "@/ui/clauses";

export const metadata: Metadata = { title: "Cookies", description: `The four cookies ${BRAND.name} uses, when you get each one, and why nobody asks you to accept them.` };

/** Every cookie there is. `e2e/account.spec.ts` checks that a browser which did everything holds no others. */
const COOKIES: { name: string; when: string; what: string; lasts: string }[] = [
  { name: "fettle.session_token", when: "You sign in", what: "Keeps you signed in. Signing out removes it.", lasts: "Up to 30 days" },
  { name: VISITOR_COOKIE, when: "You first do something here, such as upload a file, ask for a price or save a design", what: "A random number, so that your things are still there when you come back without an account.", lasts: "A year" },
  { name: PLACE_COOKIE, when: "You tell us your suburb", what: "Your suburb, so that you do not have to type it again.", lasts: "A year" },
  { name: KEYS_COOKIE, when: "You open a private link from one of our emails", what: "Lets this browser open that order, brief or price.", lasts: "Six months" },
];

export default function Page() {
  return (
    <div className="wrap pb-20 md:pb-28">
      <PageHead title="Cookies">If you only look around, we put nothing on your device. No cookies, and nothing else either.</PageHead>
      <Suspense><DraftNotice who={false} className="mb-10" /></Suspense>
      <section aria-labelledby="four">
        <h2 id="four" className="text-2xl">Four, and each one does a job</h2>
        <p className="prose mt-4">You get a cookie at the moment you do the thing it is for, and that thing does not work without it.</p>
        <dl className="mt-8 border-t-2 border-ink">
          {COOKIES.map((c) => (
            <div key={c.name} className="grid gap-x-10 gap-y-1 border-b border-line py-5 md:grid-cols-[16rem_minmax(0,1fr)_9rem]">
              <dt className="font-bold break-words">{c.name}</dt>
              <dd><b className="block font-bold">{c.when}</b><span className="text-ash">{c.what}</span></dd>
              <dd className="figures text-sm text-ash md:text-right">{c.lasts}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="ask" className="mt-14">
        <h2 id="ask" className="text-2xl">Why nobody asks you to accept them</h2>
        <div className="prose mt-4 grid gap-4">
          <p>None of them is for ads, for counting visits or for following you to other sites, and no other company sets one here. So there is nothing to say yes or no to.</p>
          <p>You can delete them in your browser at any time. If you have no account, delete them only when you are finished: your uploads, prices and bag can no longer be found after that.</p>
          <Suspense><Paying /></Suspense>
          <p>We do count how many visits reach each step, such as “saw a price”. The number that joins the steps of one visit is made up when you arrive, stays in the open page and is gone when you close it. If your browser asks sites not to track you, we do not count what you look at. The <Link href="/privacy" className="link">privacy page</Link> says what else we keep.</p>
        </div>
      </section>
    </div>
  );
}

async function Paying() {
  await io();
  return env().PAYMENTS === "stripe" && <p>You pay on Stripe’s own page. It is not part of this site, and it sets cookies of its own.</p>;
}
