import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { count, date, day, dayMonth, dayRange, money, moneyShort, when } from "@/lib/format";
import { whole } from "@/lib/typed";
import { briefsUnderWay, markSeen, news, pastOrders, printsUnderWay, unusedPrices, waitingHere, type BriefUnderWay, type PastOrder, type PrintUnderWay, type UnusedPrice } from "@/server/account";
import type { Look } from "@/server/look";
import { getViewer } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { STATUS_LABEL } from "@/server/orders/state";
import { AgainButton } from "@/app/orders/[code]/actions";
import { Notice, Status } from "@/ui/bits";
import { Holding, RowsHold } from "@/ui/hold";
import { KeepFresh } from "@/ui/keep-fresh";
import { Tile } from "@/ui/look";
import { DeletePrice } from "./delete-price";
import { ForgetMe } from "./forget-me";
import { ResendButton } from "@/ui/resend-button";
import { one } from "@/ui/searched";
import { plain } from "@/ui/words";

export default function Page(p: PageProps<"/account">) {
  return <Suspense fallback={<Holding><RowsHold className="mt-18" title="w-56 text-2xl" picture="w-[4.5rem]" /></Holding>}><Home {...p} /></Suspense>;
}

/** Past orders come 200 at a time, up to this many times. */
const FARTHEST = 5;
/** Work that is not finished yet: what fits on a page, and what somebody gets who asks for all of it. */
const AT_FIRST = 60, ALL = 500;

async function Home({ searchParams }: PageProps<"/account">) {
  const q = await searchParams, v = await getViewer(), { user, userId } = v, far = whole(one(q.all), 0, FARTHEST), most = one(q.open) === "1" ? ALL : AT_FIRST;
  const [prints, briefs, prices, past, latest] = await Promise.all([printsUnderWay(v, most), briefsUnderWay(v, most), unusedPrices(v), pastOrders(v, far * 200 || 8), userId ? news(userId) : []]);
  after(() => markSeen(userId));
  const asks = [...prints.flatMap(printAsk), ...briefs.flatMap(briefAsk), ...prices.flatMap(priceAsk)];
  const quiet = new Set(asks.map((a) => a.key)), rest = <T extends { code?: string; id?: string }>(list: T[]) => list.filter((x) => !quiet.has((x.code ?? x.id)!));
  const coming = rest(prints), drawing = rest(briefs), unused = rest(prices);
  const nothing = !prints.length && !briefs.length && !prices.length && !past.orders.length;
  if (!user && nothing) redirect((await waitingHere(v)).any ? "/account/saved" : "/sign-in?next=/account");
  return (
    <>
      {(coming.length > 0 || drawing.length > 0) && <KeepFresh seconds={45} />}
      <h1 className="sr-only">Orders and projects</h1>
      <div className="mt-8 grid gap-3">
        {!user && <p className="max-w-prose">We keep this list for you in this browser. To see it on your other devices too, <Link href="/sign-up?next=/account" className="link">create an account</Link> and it moves there with you.</p>}
        {user && one(q.confirmed) === "1" && <Notice title="Your email is confirmed">Anything you ordered or asked for with {user.email} before you had an account is on this page too.</Notice>}
        {user && !user.emailVerified && <Notice title="Confirm your email">{emailLive() ? <>Open the link we sent to {user.email}. Orders you made with it before you had an account will then show up here.<ResendButton /></> : <>Orders you made with {user.email} before you had an account show up here once it is confirmed. This test site does not send email, so someone with staff access has to open the link for you.</>}</Notice>}
      </div>
      {nothing ? <Fresh /> : (
        <div className={cx("mt-10 grid gap-x-14 gap-y-14", latest.length > 0 && "lg:grid-cols-[minmax(0,1fr)_19rem]")}>
          <div className="grid min-w-0 content-start gap-14">
            {asks.length > 0 && (
              <section aria-labelledby="asks">
                <h2 id="asks" className="text-2xl">{asks.length === 1 ? "One thing needs you" : `${asks.length} things need you`}</h2>
                <ul className="mt-5 border-t-[3px] border-ink">
                  {asks.map((a, i) => (
                    <li key={a.key} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-5 gap-y-3 border-b border-ink py-4 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]">
                      <Tile look={a.look} />
                      <div className="min-w-0"><h3 className="text-lg break-words"><Link href={a.href} className="hover:underline">{a.title}</Link></h3><p className="mt-0.5">{a.say}</p></div>
                      <Link href={a.href} className={cx("btn btn-sm col-start-2 justify-self-start sm:col-start-auto", i ? "btn-plain" : "btn-go")}>{a.act}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {coming.length > 0 && <OnTheWay prints={coming} />}
            {drawing.length > 0 && (
              <section aria-labelledby="drawing">
                <h2 id="drawing" className="text-xl">Being designed</h2>
                <ul className="mt-4 border-t-2 border-ink">
                  {drawing.map((b) => (
                    <li key={b.code} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-4 border-b border-line py-3">
                      <Tile look={{ src: b.image, tint: null, size: null, own: true }} />
                      <div className="min-w-0"><Link href={`/requests/${b.code}`} className="link font-bold">{b.title}</Link><p className="text-sm text-ash">{b.stage === "changes_requested" ? `${b.designer} is making your changes.` : b.stage ? `${b.designer} is designing it.${b.dueOn ? ` Files by ${day(b.dueOn)}.` : ""}` : `Waiting for ${count(b.asked, "designer")} to answer.`}</p></div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {Math.max(prints.length, briefs.length) === AT_FIRST && <p><Link href="/account?open=1" className="link text-sm">Show everything that is not finished yet</Link></p>}
            {unused.length > 0 && <Prices list={unused} />}
            {past.orders.length > 0 && <Past list={past.orders} next={past.more && far < FARTHEST ? far + 1 : null} />}
            {!user && <ForgetMe />}
          </div>
          {latest.length > 0 && (
            <section aria-labelledby="latest" className="lg:border-l lg:border-line lg:pl-9">
              <h2 id="latest" className="text-lg">Latest</h2>
              <ol className="mt-3 border-t border-line text-sm">
                {latest.map((n) => (
                  <li key={n.id} className="border-b border-line py-3">
                    <Link href={n.href} className={cx("hover:underline", !n.readAt && "font-bold")}>{n.title}</Link>{!n.readAt && <span className="sr-only"> (new)</span>}
                    {n.body && <p className="line-clamp-2 break-words text-ash">{n.body}</p>}
                    <time dateTime={n.at.toISOString()} className="figures block text-xs text-ash">{when(n.at)}</time>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </>
  );
}

type Ask = { key: string; look: Look; title: string; say: ReactNode; act: string; href: string };

function printAsk(o: PrintUnderWay): Ask[] {
  const a = { key: o.code, look: o.look, title: o.title, href: `/orders/${o.code}` };
  if (o.status === "needs_customer") return [{ ...a, say: o.byHand ? "The maker who worked out the price has not taken it. You can have your money back." : `Nobody nearby can print it for ${money(o.totalCents)}. Wait for someone, or get your money back.`, act: "Decide" }];
  if (o.status === "ready") return [{ ...a, say: `${o.maker} has it ready for you.`, act: "See where to collect" }];
  if (o.status === "delivered" && !o.problem) return [{ ...a, say: <>Check it over{o.deliveredAt && <> by {when(new Date(o.deliveredAt.getTime() + POLICY.daysToCheck * 86_400_000))}</>}. After that {o.maker} is paid.</>, act: "Check it" }];
  return [];
}
function briefAsk(b: BriefUnderWay): Ask[] {
  const a = { key: b.code, look: { src: b.image, tint: null, size: null, own: true }, title: b.title, href: `/requests/${b.code}` };
  if (b.stage === "delivered") return [{ ...a, say: `${b.designer} sent files for you to check.`, act: "Check the files" }];
  if (b.stage) return [];
  if (b.quotes) return [{ ...a, say: `${count(b.quotes, "quote")}${b.lowest ? `, from ${moneyShort(b.lowest)}` : ""}.`, act: b.quotes > 1 ? "Compare quotes" : "Read the quote" }];
  if (b.asked) return [];
  return [{ ...a, say: b.tried ? `${b.tried === 1 ? "The designer you asked has" : "The designers you asked have"} not given you a price. You can ask somebody else.` : "Nobody has seen this yet. Choose who should give you a price.", act: b.tried ? "Ask somebody else" : "Choose designers", href: `${a.href}?choose=1` }];
}
const priceAsk = (p: UnusedPrice): Ask[] => (p.offers && p.status !== "priced" ? [{ key: p.id, look: p.look, title: p.title, say: `${count(p.offers, "maker")} priced this by hand.`, act: "See the price", href: `/quote/${p.id}` }] : []);

/** Set out like the distance signs on a highway: the name on the left, how far off it is on the right. */
function OnTheWay({ prints }: { prints: PrintUnderWay[] }) {
  return (
    <section aria-labelledby="coming" className="sheet sheet-flush px-5 pt-5 pb-3 sm:px-8 sm:pt-7 sm:pb-5">
      <h2 id="coming" className="text-2xl">On the way</h2>
      <ul className="mt-4 border-t-[3px] border-ink">
        {prints.map((o) => {
          const by = o.delivery === "collect" ? o.dispatchBy && `Ready ${day(o.dispatchBy)}` : o.arriveFrom && o.arriveTo && dayRange(o.arriveFrom, o.arriveTo);
          return (
            <li key={o.code} className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-5 gap-y-2 border-b border-line py-4 last:border-0 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
              <Tile look={o.look} />
              <div className="min-w-0">
                <h3 className="text-lg break-words"><Link href={`/orders/${o.code}`} className="hover:underline">{o.title}</Link></h3>
                <p className="text-sm text-ash">{o.problem ? "Our team is looking at your problem report." : WHERE[o.status]?.(o) ?? STATUS_LABEL[o.status]}{o.trackingUrl && <> <a className="link text-ink" href={o.trackingUrl} rel="noreferrer" target="_blank">Track it</a></>}</p>
              </div>
              <p className="figures col-start-2 text-lg leading-tight font-extrabold tracking-tight sm:col-start-auto sm:text-right sm:text-xl">{o.status === "waitlisted" ? "No date yet" : by || "No date yet"}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
const WHERE: Partial<Record<PrintUnderWay["status"], (o: PrintUnderWay) => string>> = {
  finding_maker: () => "Waiting for a maker to accept. The date holds if they answer in time.", waitlisted: () => "On the waiting list. You can cancel for a full refund.", accepted: (o) => `In the queue at ${o.maker}.`, printing: (o) => `${o.maker} is printing it.`,
  dispatched: (o) => `Posted${o.carrier ? ` with ${o.carrier}` : ""}.`, delivered: () => "Delivered.",
};

function Prices({ list }: { list: UnusedPrice[] }) {
  const rows = (some: UnusedPrice[]) => some.map((p) => (
          <li key={p.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-4 border-b border-line py-3">
            <Tile look={p.look} />
            <div className="min-w-0"><Link href={`/quote/${p.id}`} className="link font-bold break-words">{p.title}</Link><p className="figures text-sm text-ash">{p.quantity} × {plain(p.material)}{p.colour && `, ${p.colour.toLowerCase()}`}. {p.inBag ? "In your bag." : `Held until ${dayMonth(p.expiresAt)}.`}</p><DeletePrice id={p.id} title={p.title} /></div>
            <p className="figures text-right font-bold">{p.totalCents !== null ? money(p.totalCents) : <span className="text-sm font-normal text-ash">{p.status === "manual_requested" ? "Asking makers" : "No price yet"}</span>}</p>
          </li>
  ));
  return (
    <section aria-labelledby="prices">
      <h2 id="prices" className="text-xl">Prices you have not used</h2>
      <ul className="mt-4 border-t-2 border-ink">{rows(list.slice(0, 4))}</ul>
      {list.length > 4 && <details className="group"><summary className="link mt-3 w-fit text-sm group-open:hidden">Show {list.length - 4} more</summary><ul>{rows(list.slice(4))}</ul></details>}
    </section>
  );
}

function Past({ list, next }: { list: PastOrder[]; next: number | null }) {
  return (
    <section aria-labelledby="past" id="all" className="scroll-mt-6">
      <h2 id="past" className="text-xl">Past orders</h2>
      <table className="data mt-3">
        <thead><tr><th>Order</th><th className="hidden sm:table-cell">Status</th><th className="text-right!">Paid</th><th className="w-0"><span className="sr-only">Order again</span></th></tr></thead>
        <tbody>
          {list.map((o) => {
            const href = o.requestCode ? `/requests/${o.requestCode}` : `/orders/${o.code}`, how = o.status === "completed" ? (o.refundedCents ? "Part refunded" : "Finished") : STATUS_LABEL[o.status];
            return (
              <tr key={o.code}>
                <td><Link href={href} className="link font-bold break-words">{o.title}</Link><span className="figures block text-ash">{o.who ? `${o.who}, ` : ""}{o.placedAt && date(o.placedAt)}</span><span className="mt-1 block sm:hidden"><Status tone={o.status === "completed" ? "off" : "problem"}>{how}</Status></span>{o.status === "completed" && !o.reviewed && <Link href={href} className="link text-ash">Leave a review</Link>}</td>
                <td className="hidden sm:table-cell"><Status tone={o.status === "completed" ? "off" : "problem"}>{how}</Status></td>
                <td className="figures text-right whitespace-nowrap"><b>{money(o.totalCents)}</b>{o.refundedCents > 0 && <span className="block text-ash">{money(o.refundedCents)} back</span>}</td>
                <td className="py-0! text-right align-middle! whitespace-nowrap">{o.kind === "print" && o.canRepeat && <AgainButton code={o.code} label="Order again" />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {next && <p className="mt-4"><Link href={`/account?all=${next}#all`} scroll={next < 2} className="link text-sm">{next < 2 ? "Show all your orders" : "Show older orders"}</Link></p>}
    </section>
  );
}

/** A new account has nothing to list, so it offers the three ways to start. */
function Fresh() {
  const ways = [["/designs", "Find something to print", "Ready-made designs with a price on each one."], ["/upload", "Upload a 3D file", "Drop in an STL, 3MF, OBJ or STEP and see what it costs."], ["/brief", "Get something designed", "Describe it or send a photo, and designers reply with prices."]] as const;
  return (
    <section className="mt-10" aria-labelledby="fresh">
      <h2 id="fresh" className="text-2xl">Nothing here yet</h2>
      <p className="mt-2 max-w-prose">Your orders, quotes and projects will show up on this page. Start with one of these.</p>
      <ul className="mt-6 max-w-3xl border-t-[3px] border-ink">
        {ways.map(([href, name, say]) => <li key={href} className="border-b border-ink"><Link href={href} className="group grid gap-x-8 py-5 sm:grid-cols-[1fr_1.2fr] sm:items-baseline"><span className="text-xl font-extrabold tracking-tight group-hover:underline">{name}</span><span className="text-ash">{say}</span></Link></li>)}
      </ul>
    </section>
  );
}
