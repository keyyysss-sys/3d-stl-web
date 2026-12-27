import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { count, dayLong, dayRange, duration, grams, money, when } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { getViewer } from "@/server/auth/viewer";
import { emailLive } from "@/server/email/outbox";
import { Refused } from "@/server/errors";
import { titles } from "@/server/orders/parcel";
import { STATUS_LABEL } from "@/server/orders/state";
import { orderView, printSteps, type OrderView } from "@/server/orders/view";
import { Docket, Notice, Said, Specs } from "@/ui/bits";
import { Block, Holding, Line, LinesHold, Paper, SheetHold, TagHold } from "@/ui/hold";
import { KeepFresh } from "@/ui/keep-fresh";
import { LinkNeeded } from "@/ui/link-needed";
import { NameTag } from "@/ui/name-tag";
import { RefundLines } from "@/ui/refund-lines";
import { one } from "@/ui/searched";
import { Steps } from "@/ui/steps";
import { Thread } from "@/ui/thread";
import { Viewer } from "@/ui/viewer";
import { Seen } from "@/ui/seen";
import { plain } from "@/ui/words";
import { AgainButton, AskThemButton, CancelButton, ProblemForm, ReceivedButton, ReviewForm, WaitButton } from "./actions";

export const metadata: Metadata = { title: "Your order", robots: { index: false }, referrer: "no-referrer" };

export default function Page(p: PageProps<"/orders/[code]">) {
  return <Suspense fallback={<Coming />}><Order {...p} /></Suspense>;
}

const Coming = () => (
  <Holding>
    <div className="wrap pb-20">
      <div className="pt-8 pb-6 md:pt-12"><Line className="w-64 max-w-full text-sm" /><Line className="mt-1 w-[28rem] max-w-full text-3xl" /></div>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <SheetHold className="p-6 sm:p-8"><Line className="w-80 max-w-full text-2xl" /><Line n={2} className="mt-3" /></SheetHold>
          <div className="mt-9 flex gap-3">{[0, 1, 2, 3, 4, 5].map((i) => <Block key={i} className="h-[22px] flex-1" />)}</div>
          <div className="mt-20 border-t-2 border-ink pt-5"><Line className="mb-5 w-56 text-xl" /><Block className="h-40" /></div>
        </div>
        <div>
          <div className="mat grid gap-4 p-4 pt-7 pl-7"><Paper className="rounded-[3px]! p-1.5"><Block className="aspect-[4/3]" /></Paper><TagHold className="z-10 -mt-12 ml-4 w-full max-w-[min(18rem,calc(100%-1rem))]" /></div>
          <LinesHold n={5} className="mt-3" /><LinesHold n={3} className="mt-8" />
        </div>
      </div>
    </div>
  </Holding>
);

async function Order({ params, searchParams }: PageProps<"/orders/[code]">) {
  const { code } = await params, viewer = await getViewer();
  let v: OrderView;
  try {
    v = await orderView(viewer, decodeURIComponent(code));
  } catch (e) {
    if (e instanceof Refused && e.status === 404) return <LinkNeeded what="order" back={`/orders/${code}`} signedIn={!!viewer.user} />;
    throw e;
  }
  if (v.requestCode) redirect(`/requests/${v.requestCode}`);
  // Whoever is making it, or the person we are asking right now.
  const who = v.maker ?? v.asked, turn = v.part?.meshId && v.part.size && !v.part.image;
  const o = v.order, q = await searchParams, fresh = one(q.new) === "1", at = { here: `/orders/${o.code}`, page: q.messages }, busy = !["completed", "cancelled", "refunded"].includes(o.status);
  return (
    <div className="wrap pb-20">
      {/* Choosing the first maker takes a second or two, so look again soon until there is a name to show. */}
      {busy && <KeepFresh seconds={o.status === "finding_maker" && !v.asked ? 3 : 20} />}
      <Seen path={`/orders/${o.code}`} />
      <header className="pt-8 pb-6 md:pt-12">
        <p className="figures text-sm text-ash">Order {o.code}{o.placedAt && <>, placed {when(o.placedAt)}</>}</p>
        <h1 className="mt-1 text-3xl break-words">{fresh && o.status === "finding_maker" ? "Thank you. It is ordered." : o.title}</h1>
        {fresh && <p className="mt-2 text-lg">{o.title}. {emailLive() ? <>Your receipt is on its way to {o.email}.</> : "This test site does not send email. To come back, open this page’s address again in this browser."}</p>}
      </header>
      {v.simulated && o.placedAt && <Notice className="mb-6">This order was made with a simulated payment. No money was taken and nobody will really print it.</Notice>}
      {v.testMode && <Notice className="mb-6">This order was paid with a Stripe test card. No money was taken.</Notice>}
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <section className="sheet sheet-flush p-6 sm:p-8" style={matStyle(who?.mat)} aria-labelledby="now">
            <Now v={v} />
            {v.parcel.length > 0 && <p className="mt-6 border-t border-line pt-4 text-sm">In the same parcel: {v.parcel.map((x, i) => <span key={x.code}>{i > 0 && ", "}<Link href={`/orders/${x.code}`} className="link font-bold">{x.title}</Link> ({STATUS_LABEL[x.status].toLowerCase()})</span>)}.{o.status === "dispatched" && " Check each one when it arrives, and confirm it on its own page."}</p>}
          </section>
          {o.placedAt && <Steps className="mt-9" steps={printSteps(o, v.events)} />}
          {v.can.review && <Section title={`How did ${v.maker!.name} do?`}><ReviewForm code={o.code} /></Section>}
          {v.review && <Section title="Your review"><p><b className="figures">{v.review.rating} out of 5.</b> {v.review.body}</p></Section>}
          {o.placedAt && (v.threadId || !(["cancelled", "refunded"].includes(o.status) || v.stuck?.why === "theirs")) && <Section id="messages" title={v.maker ? `Messages with ${v.maker.name}` : "Messages"}>
            {v.threadId ? <Thread {...at} threadId={v.threadId} empty="Nothing yet. Ask about fit, finish or timing here, and it stays with your order." /> : <p className="text-ash">You can message the maker as soon as one accepts the job.</p>}
          </Section>}
          {v.earlier.map((t) => <details key={t.id} open={t.unread || !!q.messages} className="mt-8"><summary className="link w-fit cursor-pointer text-sm">Earlier messages with {t.name}</summary><div className="mt-5"><Thread {...at} threadId={t.id} empty="" /></div></details>)}
          <Section title="What has happened">
            <ol className="border-t border-line">{v.events.map((e) => <li key={e.id} className="grid gap-x-6 border-b border-line py-3 text-sm sm:grid-cols-[9rem_1fr]"><time className="figures text-ash" dateTime={e.at.toISOString()}>{when(e.at)}</time><span>{e.message}</span></li>)}</ol>
          </Section>
        </div>
        <aside>
          {/* The part and the person making it, on the maker's own mat. */}
          {(v.part?.image || turn || who) && (
            <div className="mat grid gap-4 p-4 pt-7 pl-7" style={matStyle(who?.mat)}>
              {v.part?.image ? (
                <div className="lying relative aspect-[4/3] overflow-hidden rounded-[3px] border-[6px] border-paper" style={{ background: v.part.tint ?? undefined }}><Image src={v.part.image} alt="" fill loading="eager" sizes="22rem" className="object-cover" /></div>
              ) : turn && <div className="lying overflow-hidden rounded-[3px] border-[6px] border-paper bg-paper"><Viewer className="aspect-[4/3]" meshId={v.part!.meshId!} size={v.part!.size!} label={`3D view of ${o.title}`} /></div>}
              {who && <NameTag tag={{ does: `Prints in ${who.suburb}`, ...who }} href={who.slug ? `/printers/${who.slug}` : undefined} className={cx("w-full max-w-72", v.part?.image && "z-10 -mt-12 ml-4 max-w-[min(18rem,calc(100%-1rem))]!")} />}
            </div>
          )}
          {v.part?.image && v.part.colour && v.part.otherColour && <p className="mt-2 text-sm text-ash">Yours will be {v.part.colour.toLowerCase()}, not the colour in the picture.</p>}
          {v.part && <Specs className="mt-3" rows={[
            ["Quantity", String(v.part.quantity)], ["Material", `${plain(v.part.material)}${v.part.colour ? `, ${v.part.colour.toLowerCase()}` : ""}`],
            ...(v.printer ? [["Printer", v.printer] as [string, ReactNode]] : []),
            ...(v.price.printSeconds ? [["Print time", duration(v.price.printSeconds)] as [string, ReactNode], ["Plastic", grams(v.price.grams)] as [string, ReactNode]] : []),
          ]} />}
          {v.said && <Said className="mt-5" said={v.said} you="customer" />}
          <div className="mt-8"><Docket totalLabel={o.placedAt ? "Paid" : o.status === "awaiting_payment" ? "To pay" : "Not paid"} lines={[{ label: "Printing", cents: v.price.itemsCents }, { label: o.delivery === "collect" ? "Collection" : "Delivery", cents: v.price.shippingCents, note: v.price.shippingLabel, zero: o.delivery === "ship" ? "Included" : undefined }]} totalCents={o.totalCents} foot={v.price.gstIncludedCents ? `Includes ${money(v.price.gstIncludedCents)} GST` : undefined} /></div>
          <RefundLines refunds={v.refunds} />
          {o.shipTo && <address className="mt-8 text-sm not-italic"><b>Posting to</b><br />{o.shipTo.name}<br />{o.shipTo.line1}{o.shipTo.line2 && <>, {o.shipTo.line2}</>}<br />{o.shipTo.suburb} {o.shipTo.state} {o.shipTo.postcode}</address>}
          <div className="mt-8 grid justify-items-start gap-1">
            {v.can.again && o.placedAt && <AgainButton code={o.code} />}
            {v.can.cancel && !v.stuck && <Cancel v={v} />}
            {v.can.report && <ProblemForm code={o.code} />}
          </div>
          {!o.hasAccount && !viewer.user && <p className="mt-8 border-t border-line pt-5 text-sm">Want to see this on another device? <Link className="link" href={`/sign-up?next=${encodeURIComponent(`/orders/${o.code}`)}`}>Create an account</Link> and this order moves into it.</p>}
        </aside>
      </div>
    </div>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return <section id={id} className="mt-12 scroll-mt-6"><h2 className="mb-5 border-t-2 border-ink pt-5 text-xl">{title}</h2>{children}</section>;
}

const Cancel = ({ v, look }: { v: OrderView; look?: "plain" | "go" }) => <CancelButton code={v.order.code} total={money(v.cancelCents)} stays={v.cancelCents < v.order.totalCents ? `The ${money(v.order.totalCents - v.cancelCents)} postage stays with ${titles(v.parcel)}, still to be posted.` : undefined} look={look} />;
const Either = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-start gap-4">{children}</div>;

/** One headline for where the order is, one line on what happens next, and the one thing to do if there is one. */
function Now({ v }: { v: OrderView }) {
  const o = v.order, who = v.maker?.name, owed = v.refunds.find((r) => r.status === "failed"), back = v.refunds.findLast((r) => r.status === "succeeded");
  const say = (title: string, body: ReactNode, action?: ReactNode) => <><h2 id="now" className="text-2xl">{title}</h2><div className="mt-3 max-w-prose">{body}</div>{action && <div className="mt-6">{action}</div>}</>;
  const by = o.dispatchBy && <>{o.delivery === "collect" ? "Ready to collect" : "Posted"} by <b>{dayLong(o.dispatchBy)}</b>{o.delivery === "ship" && o.arriveFrom && o.arriveTo && <>, arriving <b>{dayRange(o.arriveFrom, o.arriveTo)}</b></>}.</>;
  // One maker has to be able to make everything in a parcel, so fewer prints are easier to place.
  const tell = emailLive() ? "We email you when we have asked somebody." : "This page says so when we have asked somebody.";
  const fewer = v.parcel.length > 0 && <p className="mt-2">It goes in one parcel with {titles(v.parcel)}, so one maker has to be able to print it all. If you cancel one of them, we ask again for the rest.</p>;
  switch (v.stuck?.why) {
    case "price": return say("Nobody can take this at your price", <><p>The nearest makers cannot do this job for what you paid. You can wait for one who can, or cancel and get your money back.</p>{fewer}</>, <Either><WaitButton code={o.code} /><Cancel v={v} look="plain" /></Either>);
    case "nobody": return say("On the waiting list", <><p>No maker can take this right now. We look again every hour, and whenever somebody comes back online. {tell} You can cancel for a full refund at any time.</p>{fewer}</>, <Cancel v={v} />);
    case "asked": return say("On the waiting list", <><p>We asked {v.stuck.asked} makers and none of them could take it. We keep offering it to others as they come free, and our team can see that you are waiting. {tell} You can cancel for a full refund at any time.</p>{fewer}</>, <Cancel v={v} />);
    case "theirs": return say(`${v.stuck.maker} cannot print this`, "They worked the price out themselves, so we cannot give the job to somebody else. Cancel it and you get all your money back. Then you can order it again and ask other makers for a price.", <Cancel v={v} look="go" />);
    case "slow": return say(`${v.stuck.maker} has not taken this`, "They worked the price out themselves, so we cannot give the job to somebody else. You can ask them again, or cancel and get all your money back.", <Either><AskThemButton code={o.code} maker={v.stuck.maker} /><Cancel v={v} look="plain" /></Either>);
    case "away": return say(`${v.stuck.maker} is away`, `They worked the price out themselves, so we cannot give the job to somebody else. We ask them as soon as they are back. ${tell} You can cancel for a full refund at any time.`, <Cancel v={v} />);
  }
  switch (o.status) {
    case "awaiting_payment": return say("Not paid yet", "This order starts once it is paid. If you closed the payment page, you can go back to it from here.", <AgainButton code={o.code} label="Go back and pay" look="go" />);
    case "finding_maker": return say("Waiting for a maker to accept", v.asked
      ? <><p>We asked <b>{v.asked.name}</b> in {v.asked.suburb}, {v.asked.state}. They have until {when(v.asked.respondBy)} to answer. {v.byHand ? "The price is theirs, so nobody else can take it. If they cannot either, you can have all your money back." : `If they cannot take it, it goes to the next nearest maker${emailLive() ? " and we email you" : ", and this page says who"}.`}</p>{by && <p className="mt-2">{by}</p>}</>
      : v.byHand ? "We are asking the maker who worked out the price now." : `We are asking the nearest maker now. If they cannot take it, it goes to the next one${emailLive() ? " and we email you" : ", and this page says who"}.`);
    case "accepted": return say(`${who} has your order`, <><p>It is in their queue. {by}</p>{v.pickup && <Pickup {...v.pickup} soon />}</>);
    case "printing": return say("Being printed now", <><p>{who} started your print. {by}</p>{v.pickup && <Pickup {...v.pickup} soon />}</>);
    case "ready": return say("Ready to collect", v.pickup && <Pickup {...v.pickup} />, v.can.confirm && <ReceivedButton code={o.code} label="I have collected it" />);
    case "dispatched": return say("On its way", <><p>{who} posted it{o.carrier && ` with ${o.carrier}`}.{o.arriveFrom && o.arriveTo && <> It should arrive <b>{dayRange(o.arriveFrom, o.arriveTo)}</b>.</>}</p>{o.trackingNumber && <p className="mt-2">Tracking number <b className="figures">{o.trackingNumber}</b>{o.trackingUrl && <>. <a className="link" href={o.trackingUrl} rel="noreferrer">Track the parcel</a></>}</p>}</>, v.can.confirm && <ReceivedButton code={o.code} label="It arrived and it is fine" />);
    case "delivered": return say("Check it over", <>If everything is right, say so and {who} is paid. If something is wrong, report it{v.checkBy && <> before <b>{when(v.checkBy)}</b></>} and they are not paid until it is sorted out.</>, v.can.confirm && <ReceivedButton code={o.code} label="Everything is fine" />);
    case "completed": return say("Finished", <>Thank you.{!v.held && ` The money goes to ${who} now.`}{v.can.review && " A short review helps the next person choose."}</>);
    case "cancelled": return !o.placedAt && v.refunds.length
      ? say("Your payment came too late", owed ? `The payment page had closed, so nothing was ordered. We still owe you ${money(owed.amountCents)}, because the refund did not go through. Our team has been told and will sort it out with you.` : `The payment page had closed, so nothing was ordered. ${back ? "Your money has been sent back to the card you paid with. Banks usually take 5 to 10 days to show it." : "We are sending all of your money back."}`)
      : !o.placedAt ? say("You did not finish ordering this", "Nothing was charged, and nobody is making it. Your settings are saved.", <AgainButton code={o.code} label="Carry on ordering" look="go" />) : say("Cancelled", <>This order will not be made. {owed ? `We still owe you ${money(owed.amountCents)}, because the refund did not go through. Our team has been told and will sort it out with you.` : back ? "Your money has been refunded." : v.refunds.length ? "Your refund is on its way." : "Nothing was charged."}</>);
    case "refunded": return owed
      ? say("We still owe you a refund", `We sent ${money(owed.amountCents)} back to your card, but your bank returned it to us. Our team has been told and will sort it out with you.`)
      : say("Refunded", !back ? "Your bank returned this payment to you, so this order is closed." : back.byHand ? "Your money has been returned to you." : "Your money has been sent back to the card you paid with. Banks usually take 5 to 10 days to show it.");
    default: return say(o.title, "");
  }
}

function Pickup({ address, notes, soon }: { address: string; notes: string; soon?: boolean }) {
  return <div className={cx("mt-3", soon && "text-sm")}><p>{soon ? "When it is ready you will collect it from" : "Collect it from"} <b>{address}</b>.</p>{notes && <p className="mt-1">{notes}</p>}<p className="mt-1 text-sm text-ash">This is someone’s home or workshop. Please keep the address to yourself. You have {count(POLICY.daysToCheck, "day")} after collecting to report a problem.</p></div>;
}
