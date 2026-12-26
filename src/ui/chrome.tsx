import Link from "next/link";
import { io } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { cache, Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { BRAND } from "@/config";
import { cx } from "@/lib/cx";
import { describeError } from "@/lib/describe-error";
import { unreadNews, waitingHere } from "@/server/account";
import { getViewer } from "@/server/auth/viewer";
import { bagIds } from "@/server/bag";
import { emailLive } from "@/server/email/outbox";
import { env } from "@/server/env";
import { anybody } from "@/server/public";
import { LINKS, Menu, NavLinks, WORK } from "./nav";

/** The name, on an offcut of the mat. */
export function Plate({ className }: { className?: string }) {
  return <span className={cx("inline-flex h-10 items-center rounded-[7px] bg-mat px-3.5 text-[1.375rem] leading-none font-extrabold tracking-tight text-paper", className)}>{BRAND.name}</span>;
}

const Count = ({ n, of }: { n: number; of?: string }) => <span className="figures ml-1.5 inline-grid h-6 min-w-6 place-items-center rounded-full bg-ink px-1.5 text-xs text-paper">{n}{of && <span className="sr-only"> {of}</span>}</span>;

/** What somebody without an account can come back to in this browser. */
const here = cache(async () => waitingHere(await getViewer()));

/** This frame is around every page, so without its database it leaves out what it cannot know. An error here would take down pages that need nothing from it. */
async function known<T>(ask: () => Promise<T>): Promise<T | null> {
  try {
    return await ask();
  } catch (e) {
    unstable_rethrow(e);
    console.error(JSON.stringify({ level: "warn", msg: "page frame shown without the database", error: describeError(e) }));
    return null;
  }
}

async function Who() {
  const got = await known(async () => {
    const v = await getViewer();
    return [v, ...await Promise.all([bagIds(v), v.userId ? unreadNews(v.userId) : 0, here()])] as const;
  });
  if (!got) return <Link href="/bag" className="py-1 text-sm font-bold whitespace-nowrap hover:underline">Bag</Link>;
  const [v, bag, news, guest] = got, n = v.user ? news : guest.answers;
  return (
    <>
      <Link href={v.user || guest.any ? "/account" : "/sign-in"} className={cx("py-1 text-sm font-bold whitespace-nowrap hover:underline", !n && !guest.any && "hidden sm:inline")}>{v.user ? "Account" : guest.any ? "Your things" : "Sign in"}{n > 0 && <Count n={n} of={v.user ? "new" : "waiting for you"} />}</Link>
      <Link href="/bag" className="py-1 text-sm font-bold whitespace-nowrap hover:underline">Bag{bag.length > 0 && <Count n={bag.length} />}</Link>
    </>
  );
}

async function MenuFoot() {
  const got = await known(() => Promise.all([getViewer(), here()]));
  if (!got) return null;
  const [{ user }, guest] = got;
  if (!user) return <>{guest.any && <Link href="/account" className="py-2 underline">Your things</Link>}<Link href="/sign-in" className="py-2 underline">Sign in</Link><Link href="/sign-up" className="py-2 underline">Create an account</Link></>;
  return (
    <>
      <Link href="/account" className="py-2 underline">Your account</Link>
      {user.role !== "member" && <Link href="/admin" className="py-2 underline">Staff tools</Link>}
      <form action={signOut}><button className="py-2 underline">Sign out</button></form>
    </>
  );
}

/** Says plainly when the people, the payments or the emails promised on screen are not real, and when there is nobody to print anything. */
async function Strip() {
  await io();
  const e = env(), there = await known(anybody) ?? "open";
  const says = [e.SHOW_DEMO === "true" && "the makers and designers marked Demo are made up", e.PAYMENTS === "simulated" && "no payment is real", e.PAYMENTS === "off" && "nothing can be ordered yet", !emailLive() && "no email is sent"].filter((x) => x !== false);
  return (
    <>
      {says.length > 0 && <p className="bg-ink px-4 py-2 text-center text-xs text-paper">Test site: {new Intl.ListFormat("en-AU").format(says)}.</p>}
      {there !== "open" && <p className="border-b-2 border-ink px-4 py-2.5 text-center text-sm">{there === "empty" ? "We are just getting started, and nobody is taking print orders yet." : "Nobody is taking print orders right now."} Got a printer? <Link href="/sell" className="link font-bold">{there === "empty" ? "Be the first" : "Join in"}</Link>.</p>}
    </>
  );
}

export function Header() {
  return (
    <>
      <Suspense><Strip /></Suspense>
      <header className="relative z-30 border-b-2 border-ink bg-paper">
        <div className="wrap flex h-16 items-center gap-7 md:h-[4.5rem]">
          <Link href="/" aria-label={`${BRAND.name}, home`} className="rounded-[7px]"><Plate /></Link>
          <nav aria-label="Main" className="hidden items-center gap-6 text-sm font-bold lg:flex"><Suspense><NavLinks items={LINKS} /></Suspense></nav>
          <div className="ml-auto flex items-center gap-5">
            <nav aria-label="Work with us" className="hidden items-center gap-5 text-sm xl:flex"><Suspense><NavLinks items={WORK} /></Suspense></nav>
            <Suspense fallback={<span className="h-6 w-16" />}><Who /></Suspense>
            <Menu signedIn={<Suspense><MenuFoot /></Suspense>} />
          </div>
        </div>
      </header>
    </>
  );
}

const COLUMNS: [string, [string, string][]][] = [
  ["Get something made", [["/designs", "Explore designs"], ["/upload", "Upload a 3D file"], ["/brief", "Get something designed"], ["/brief/fix", "Fix or replace a part"]]],
  ["Work with us", [["/sell", "Sell printing services"], ["/offer-design", "Offer design services"], ["/offer-design#students", "Design work for students"], ["/sell-designs", "List your own designs"]]],
  ["Good to know", [["/how-it-works", "How it works"], ["/printers", "Find a printer"], ["/designers", "Find a designer"], ["/licences", "Design licences"], ["/prohibited", "What we will not print"], ["/terms", "Terms"], ["/privacy", "Privacy"]]],
];

export function Footer() {
  return (
    <footer className="on-dark mt-auto bg-ink text-paper">
      <div className="wrap grid gap-10 pt-14 pb-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Plate />
          <p className="mt-4 max-w-72 text-lg leading-snug">{BRAND.tagline}</p>
          <p className="mt-4 max-w-72 text-sm text-[#b9bdc1]">All prices are in Australian dollars. Measurements are in millimetres and grams.</p>
        </div>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2 className="text-sm font-bold">{title}</h2>
            <ul className="mt-3 grid gap-2 text-sm">{links.map(([href, label]) => <li key={href}><Link href={href} className="text-[#d9dcde] hover:text-paper hover:underline">{label}</Link></li>)}</ul>
          </nav>
        ))}
      </div>
      <div className="wrap text-xs leading-relaxed text-[#b9bdc1]"><p className="border-t border-[#3a3d40] py-6">
        Suburb locations are from <a className="underline" href="https://www.geonames.org/">GeoNames</a>, used under <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Public holidays are from <a className="underline" href="https://github.com/commenthol/date-holidays">date-holidays</a>, used under <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Prices are worked out with <a className="underline" href="https://github.com/OrcaSlicer/OrcaSlicer">OrcaSlicer</a>. We are independent of the printer makers, design libraries and carriers named here.
      </p></div>
    </footer>
  );
}
