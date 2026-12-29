import type { Metadata } from "next";
import { Agree } from "@/ui/agree";
import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { money, moneyShort, size } from "@/lib/format";
import { hobby } from "@/lib/hobbies";
import { matOf, matStyle } from "@/lib/mats";
import { getViewer } from "@/server/auth/viewer";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { makerForUser } from "@/server/orders/core";
import { askedToChange, earnings, modelChoices, ratesOf, setupOf, type MakerRow } from "@/server/orders/maker-view";
import { freshAccount } from "@/server/payments/service";
import { getPlace } from "@/server/place";
import { printersOf } from "@/server/people/makers";
import { worked } from "@/server/public";
import { SendForReview } from "@/app/maker/controls";
import { PrinterForm } from "@/app/maker/printers/printer-form";
import { ProfileForm } from "@/app/maker/settings/profile-form";
import { RatesForm } from "@/app/maker/settings/rates-form";
import { Notice } from "@/ui/bits";
import { whatYouKeep } from "@/server/quotes/pricing";
import { PayoutSetup } from "@/ui/earnings";
import { NameTag } from "@/ui/name-tag";
import { makerTag } from "@/ui/people";
import { ConfirmFirst } from "@/ui/confirm-first";
import { one } from "@/ui/searched";
import { SetupNav, type SetupStep } from "@/ui/setup-nav";
import { StepHeading } from "@/ui/step-heading";
import { Track } from "@/ui/track";
import { inline, plain } from "@/ui/words";

export const metadata: Metadata = { title: "Set up your workshop", robots: { index: false } };

export default function Page(p: PageProps<"/sell/start">) {
  return <Suspense fallback={<div className="wrap py-10"><div className="hold h-[70vh]" /></div>}><Setup {...p} /></Suspense>;
}

const TITLE = { you: "Tell customers about you", printers: "Add your printer", postage: "Set your postage prices", payouts: "Where should your money go?", check: "Ready to send?" } as const;
type StepId = keyof typeof TITLE;

async function Setup({ searchParams }: PageProps<"/sell/start">) {
  const q = await searchParams, v = await getViewer();
  // What they wrote on the tag at /sell comes along, through making an account too.
  const tag = { displayName: (one(q.name) ?? "").trim().slice(0, 60), into: hobby(one(q.into)) ? [one(q.into)!] : [], mat: matOf(one(q.mat)).id };
  if (!v.user) redirect(`/sign-up?next=${encodeURIComponent(`/sell/start?${new URLSearchParams({ name: tag.displayName, mat: tag.mat, ...(tag.into[0] && { into: tag.into[0] }) })}`)}`);
  const m = await makerForUser(db, v.user.id);
  if (m && (m.status === "active" || m.status === "suspended")) redirect("/maker");
  if (one(q.back)) await freshAccount(v.user.id);
  const s = await setupOf(m, v.user.id), pay = env().PAYMENTS !== "off", posts = !m || m.offersShipping;
  const all: (SetupStep & { id: StepId })[] = [
    { id: "you", label: "About you", done: s.profile, open: true },
    { id: "printers", label: "Your printers", done: s.printers > 0, open: s.profile },
    ...(posts ? [{ id: "postage" as const, label: "Postage prices", done: s.rates > 0, open: s.profile }] : []),
    { id: "payouts", label: "Where money goes", note: s.payouts ? undefined : "Can wait until your first job", done: s.payouts, open: s.profile },
    { id: "check", label: "Send for checking", done: m?.status === "pending_review", open: s.printers > 0 && (!posts || s.rates > 0) },
  ];
  const next = all.find((x) => !x.done && (x.id !== "payouts" || pay))?.id ?? "check";
  const asked = all.find((x) => x.id === one(q.step) && x.open)?.id;
  const at: StepId = m?.status === "pending_review" ? "check" : asked ?? (one(q.back) || one(q.again) ? (s.payouts ? next : "payouts") : next);

  const changes = m?.status === "draft" ? await askedToChange(v.user.id, "maker") : null;

  return (
    <div className="wrap grid gap-x-16 gap-y-8 pt-8 pb-24 md:grid-cols-[15rem_minmax(0,1fr)] md:pt-14">
      <Track event="sell_start" journey="sell" />
      <div className="md:sticky md:top-8 md:self-start"><SetupNav base="/sell/start" steps={all} at={at} /></div>
      <div className="max-w-3xl min-w-0">
        {m?.status === "pending_review" ? <Waiting m={m} payouts={s.payouts || !pay} /> : (
          <>
            {changes && <Notice className="mb-8" title="We looked at your workshop and need one change">{changes}</Notice>}
            <StepHeading step={at}>{TITLE[at]}</StepHeading>
            <div className="mt-8">
              {at === "you" && <ProfileForm setup profile={m} tag={tag} place={m ? undefined : await getPlace()} />}
              {at === "printers" && <Printers m={m!} adding={!!one(q.add) || !s.printers} next={posts ? "postage" : pay ? "payouts" : "check"} />}
              {at === "postage" && <Postage m={m!} />}
              {at === "payouts" && <><PayoutSetup e={await earnings(v.user.id, "print")} page="sell" back={!!one(q.back)} again={!!one(q.again)} /><Link href="/sell/start?step=check" className="btn-quiet mt-5 inline-flex items-center">{s.payouts ? "Go on" : "Do this later"}</Link></>}
              {at === "check" && <Check m={m!} email={v.user.email} confirmed={v.user.emailVerified} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

async function Printers({ m, adding, next }: { m: MakerRow; adding: boolean; next: StepId }) {
  const [list, models, jobs] = await Promise.all([printersOf([m.id], false), modelChoices(), worked()]);
  if (adding) return <PrinterForm setup models={models} examples={jobs} feeBps={env().PLATFORM_FEE_BPS} />;
  return (
    <>
      <ul className="border-t-2 border-ink">{list.map((p) => <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 border-b border-line py-4"><div><h2 className="text-lg">{p.nickname}</h2><p className="text-sm">{p.model.manufacturer} {p.model.model}, {p.materials.map((x) => plain(x.name)).join(", ")}</p></div><Link className="link text-sm" href={`/maker/printers?edit=${p.id}`}>Edit<span className="sr-only"> {p.nickname}</span></Link></li>)}</ul>
      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3"><Link href={`/sell/start?step=${next}`} className="btn btn-go">Go on</Link><Link href="/sell/start?step=printers&add=1" className="btn btn-plain">Add another printer</Link></div>
    </>
  );
}

async function Postage({ m }: { m: MakerRow }) {
  return <><p className="mb-6 max-w-prose">Customers pay exactly what you set here, so check what your carrier charges you first. Start with one or two sizes. You can change them whenever you like.</p><RatesForm setup rates={await ratesOf(m.id)} state={m.state} /></>;
}

/** What customers will see, priced on a real job, before it goes to be checked. */
async function Check({ m, email, confirmed }: { m: MakerRow; email: string; confirmed: boolean }) {
  const [printers, rates, jobs] = await Promise.all([printersOf([m.id], false), ratesOf(m.id), worked()]);
  const p = printers[0], stock = p?.materials.find((x) => x.inStock) ?? p?.materials[0];
  const job = jobs.find((j) => j.runs.some((r) => r.modelId === p?.modelId)), run = job?.runs.find((r) => r.modelId === p?.modelId);
  const price = run && stock ? whatYouKeep(run, { hourlyRateCents: p.hourlyRateCents, setupFeeCents: p.setupFeeCents, minimumJobCents: p.minimumJobCents, pricePerKgCents: stock.pricePerKgCents }, env().PLATFORM_FEE_BPS) : null;
  return (
    <>
      <p className="max-w-prose">This is what people nearby will see. We look over every new maker by hand and let you know when you are live.</p>
      <div className="mat mt-6 grid gap-5 p-4 pt-7 pl-7 sm:p-6 sm:pt-9 sm:pl-9" style={matStyle(m.mat)}>
        <NameTag big as="h2" tag={makerTag(m)} className="w-full max-w-sm" />
        <div className="lying rounded-[3px] bg-paper p-5 text-ink sm:p-6">
          <p className="max-w-prose font-text text-[1.0625rem] leading-relaxed whitespace-pre-line">{m.bio}</p>
          <p className="mt-3 text-sm">{m.suburb}, {m.state}. {m.offersShipping && m.offersCollection ? "Posts, or you can collect" : m.offersShipping ? "Posts only" : "Collection only"}.</p>
          <ul className="mt-5 border-t border-line text-sm">{printers.map((x) => <li key={x.id} className="border-b border-line py-3"><b>{x.model.manufacturer} {x.model.model}</b>, up to {size(x.model.usableX, x.model.usableY, x.model.usableZ)}<span className="block text-ash">{x.materials.map((y) => plain(y.name)).join(", ")}. {moneyShort(x.hourlyRateCents)} an hour.</span></li>)}</ul>
          {rates.length > 0 && <p className="mt-4 text-sm">Postage from {money(Math.min(...rates.map((r) => r.priceCents)))}</p>}
        </div>
      </div>
      {price && job && <p className="figures mt-6 max-w-prose">At your prices, our <b>{inline(job.title)}</b> would cost a customer <b>{money(price.itemsCents)}</b> plus delivery, and you would keep <b>{money(price.itemsCents - price.platformFeeCents)}</b>. <Link href="/sell/start?step=printers" className="link">Change your prices</Link></p>}
      {!confirmed && <Notice className="mt-7" title="Confirm your email first"><ConfirmFirst email={email} /></Notice>}
      <Agree by="sending this" also="you are 18 or older" className="mt-6 max-w-prose text-sm" />
      <div className="mt-4"><SendForReview disabled={!confirmed} /></div>
    </>
  );
}

function Waiting({ m, payouts }: { m: MakerRow; payouts: boolean }) {
  return (
    <>
      <h1 className="text-3xl">We are checking {m.displayName}</h1>
      <p className="prose mt-5">A person looks at every new workshop and printer. We will let you know as soon as it is done, and your first jobs will show up in your workshop.</p>
      <div className="mt-8 flex flex-wrap gap-3"><Link href="/maker" className="btn btn-plain">Go to your workshop</Link>{!payouts && <Link href="/maker/payouts" className="btn btn-plain">Set up payouts while you wait</Link>}</div>
    </>
  );
}
