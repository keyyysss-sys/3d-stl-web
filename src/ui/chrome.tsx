import Link from "@/ui/link";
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
import { notices } from "@/server/notices";
import { anybody } from "@/server/public";
import { LINKS, Menu, NavLinks, PlainLinks, WORK } from "./nav";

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
  if (!got) return <Bag />;
  const [v, bag, news, guest] = got, n = v.user ? news : guest.answers;
  return (
    <>
      <Link href={v.user || guest.any ? "/account" : "/sign-in"} className={cx("py-1 text-sm font-bold whitespace-nowrap hover:underline", !n && !guest.any && "hidden sm:inline")}>{v.user ? "Account" : guest.any ? "Your things" : "Sign in"}{n > 0 && <Count n={n} of={v.user ? "new" : "waiting for you"} />}</Link>
      <Bag n={bag.length} />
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

const TEST = "bg-ink px-4 py-2 text-center text-xs text-paper", THERE = "border-b-2 border-ink px-4 py-2.5 text-center text-sm";
/** Says plainly what on this site is not real, and when there is nobody to print anything. */
async function Strip() {
  await io();
  const n = notices(await known(anybody) ?? "open");
  return (
    (n.test || n.there) && <aside aria-label="About this site">
      {n.test && <p className={TEST}>{n.test}</p>}
      {n.there && <p className={THERE}>{n.there.say} <Link href="/sell" className="link font-bold">{n.there.join}</Link>.</p>}
    </aside>
  );
}
/** Stands exactly where the strip will. `/frame.css` puts the same words in, and shows only what this site has to say now. */
const StripRoom = () => <><p className={cx("strip-test hidden", TEST)} /><p className={cx("strip-there hidden", THERE)}><b className="link" />.</p></>;

const Bag = ({ n = 0 }: { n?: number }) => <Link href="/bag" className="py-1 text-sm font-bold whitespace-nowrap hover:underline">Bag{n > 0 && <Count n={n} />}</Link>;

export function Header() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-css-tags -- it is different on every site, so it cannot be built in */}
      <link rel="stylesheet" href="/frame.css" precedence="frame" />
      <Suspense fallback={<StripRoom />}><Strip /></Suspense>
      <header className="relative z-30 border-b-2 border-ink bg-paper">
        <div className="wrap flex h-16 items-center gap-7 md:h-[4.5rem]">
          <Link href="/" aria-label={`${BRAND.name}, home`} className="rounded-[7px]"><Plate /></Link>
          <nav aria-label="Main" className="hidden items-center gap-6 text-sm font-bold lg:flex"><Suspense fallback={<PlainLinks items={LINKS} />}><NavLinks items={LINKS} /></Suspense></nav>
          <div className="ml-auto flex items-center gap-5">
            <nav aria-label="Sell or design for others" className="hidden items-center gap-5 text-sm xl:flex"><Suspense fallback={<PlainLinks items={WORK} />}><NavLinks items={WORK} /></Suspense></nav>
            {/* As wide as what a new visitor gets, so nothing beside it moves. */}
            <Suspense fallback={<><span className="invisible hidden py-1 text-sm font-bold whitespace-nowrap sm:inline">Sign in</span><Bag /></>}><Who /></Suspense>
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
  ["Good to know", [["/how-it-works", "How it works"], ["/printers", "Find a printer"], ["/designers", "Find a designer"], ["/licences", "Design licences"], ["/prohibited", "What we will not print"], ["/refunds", "Refunds"], ["/terms", "Terms"], ["/privacy", "Privacy"], ["/cookies", "Cookies"], ["/contact", "Contact"]]],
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
