import type { Metadata } from "next";
import Image from "next/image";
import { Agree } from "@/ui/agree";
import Link from "@/ui/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StudioForm } from "@/app/designer/profile/profile-form";
import { Services } from "@/app/designer/profile/services";
import { Portfolio } from "@/app/designer/profile/work";
import { SendForReview } from "@/app/designer/controls";
import { cx } from "@/lib/cx";
import { moneyShort } from "@/lib/format";
import { matStyle } from "@/lib/mats";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { askedToChange, earnings } from "@/server/orders/maker-view";
import { freshAccount } from "@/server/payments/service";
import { getPlace } from "@/server/place";
import { specialisations } from "@/server/public";
import { studioPage, studioSetup } from "@/server/requests/designer-view";
import { designerForUser } from "@/server/requests/service";
import { Notice, Studies } from "@/ui/bits";
import { ConfirmFirst } from "@/ui/confirm-first";
import { NameTag } from "@/ui/name-tag";
import { designerTag } from "@/ui/people";
import { SchoolNote } from "@/ui/school-note";
import { PayoutSetup } from "@/ui/earnings";
import { one } from "@/ui/searched";
import { SetupNav, type SetupStep } from "@/ui/setup-nav";
import { StepHeading } from "@/ui/step-heading";
import { Track } from "@/ui/track";
import { AVAILABLE } from "@/ui/words";

export const metadata: Metadata = { title: "Set up your profile", robots: { index: false } };

export default function Page(p: PageProps<"/offer-design/start">) {
  return <Suspense fallback={<div className="wrap py-10"><div className="hold h-[70vh]" /></div>}><Setup {...p} /></Suspense>;
}

const TITLE = { you: "Tell customers what you do", services: "What can they ask you for?", work: "Show what you have made", payouts: "Where should your money go?", check: "Ready to send?" } as const;
const HINT: Partial<Record<StepId, string>> = {
  services: "Start with one job you could do in your sleep. Customers can still ask you for anything else.",
  work: "One good picture is enough to begin with. Only show work you made and are allowed to show.",
};
type StepId = keyof typeof TITLE;

async function Setup({ searchParams }: PageProps<"/offer-design/start">) {
  const q = await searchParams, v = await getViewer();
  if (!v.user) redirect(`/sign-up?next=${encodeURIComponent(one(q.study) ? "/offer-design/start?study=1" : "/offer-design/start")}`);
  const d = await designerForUser(v.user.id);
  if (d && (d.status === "active" || d.status === "suspended")) redirect("/designer");
  if (one(q.back)) await freshAccount(v.user.id);
  const s = await studioSetup(d, v.user.id), pay = env().PAYMENTS !== "off";
  const all: (SetupStep & { id: StepId })[] = [
    { id: "you", label: "About you", done: s.profile, open: true },
    { id: "services", label: "Your services", done: s.services > 0, open: s.profile },
    { id: "work", label: "Your work", done: s.work > 0, open: s.profile },
    { id: "payouts", label: "Where money goes", note: s.payouts ? undefined : "Can wait until your first project", done: s.payouts, open: s.profile },
    { id: "check", label: "Send for checking", done: d?.status === "pending_review", open: s.services > 0 && s.work > 0 },
  ];
  const next = all.find((x) => !x.done && (x.id !== "payouts" || pay))?.id ?? "check";
  const asked = all.find((x) => x.id === one(q.step) && x.open)?.id;
  const at: StepId = d?.status === "pending_review" ? "check" : asked ?? (one(q.back) || one(q.again) ? (s.payouts ? next : "payouts") : next);
  // People often add a second service or picture, so once one of these steps is open it stays open until they go on.
  if (!asked && (at === "services" || at === "work")) redirect(`/offer-design/start?step=${at}`);
  const changes = d?.status === "draft" ? await askedToChange(v.user.id, "designer") : null;
  const page = d ? await studioPage(d) : null, after = (id: StepId) => all[all.findIndex((x) => x.id === id) + (id === "work" && !pay ? 2 : 1)].id;

  return (
    <div className="wrap grid gap-x-16 gap-y-8 pt-8 pb-24 md:grid-cols-[15rem_minmax(0,1fr)] md:pt-14">
      <Track event="sell_start" journey="offer" />
      <div className="md:sticky md:top-8 md:self-start"><SetupNav base="/offer-design/start" steps={all} at={at} /></div>
      <div className="max-w-3xl min-w-0">
        {d?.status === "pending_review" ? (
          <>
            <h1 className="text-3xl">We are checking {d.displayName}</h1>
            <p className="prose mt-5">A person looks at every new designer. We will let you know as soon as it is done, and your first briefs will show up in your studio.</p>
            <SchoolNote study={page!.studio.study} className="mt-8" />
            <div className="mt-8 flex flex-wrap gap-3"><Link href="/designer" className="btn btn-plain">Go to your studio</Link>{!s.payouts && pay && <Link href="/designer/payouts" className="btn btn-plain">Set up payouts while you wait</Link>}</div>
          </>
        ) : (
          <>
            {changes && <Notice className="mb-8" title="We looked at your profile and need one change">{changes}</Notice>}
            <StepHeading step={at}>{TITLE[at]}</StepHeading>
            {HINT[at] && <p className="mt-4 max-w-prose">{HINT[at]}</p>}
            {at !== "you" && page && <SchoolNote study={page.studio.study} className="mt-6" />}
            <div className="mt-8">
              {at === "you" && <StudioForm setup studying={!!one(q.study)} studio={page?.studio} kinds={await specialisations()} place={d ? undefined : await getPlace()} />}
              {at === "services" && page && <Services key={page.services.length} first list={page.services} />}
              {at === "work" && page && <Portfolio key={page.work.length} first list={page.work} />}
              {((at === "services" && s.services > 0) || (at === "work" && s.work > 0)) && <p className="mt-9"><Link href={`/offer-design/start?step=${after(at)}`} className="btn btn-go">Go on</Link></p>}
              {at === "payouts" && <><PayoutSetup e={await earnings(v.user.id, "design")} page="offer" back={!!one(q.back)} again={!!one(q.again)} /><Link href="/offer-design/start?step=check" className="btn-quiet mt-5 inline-flex items-center">{s.payouts ? "Go on" : "Do this later"}</Link></>}
              {at === "check" && page && <Check page={page} email={v.user.email} confirmed={v.user.emailVerified} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Their page in miniature, before anyone else sees it. */
function Check({ page: { studio: s, services, work }, email, confirmed }: { page: Awaited<ReturnType<typeof studioPage>>; email: string; confirmed: boolean }) {
  const pics = work.filter((w) => w.image);
  return (
    <>
      <p className="max-w-prose">This is what customers will see. We look over every new designer by hand and let you know when you are live.</p>
      <div className="mat mt-6 grid gap-5 p-4 pt-7 pl-7 sm:p-6 sm:pt-9 sm:pl-9" style={matStyle(s.mat)}>
        <NameTag big as="h2" tag={designerTag({ ...s, isDemo: false })} className="w-full max-w-sm" />
        {pics.length > 0 && <div className={cx("grid gap-4", ["max-w-64", "max-w-[33rem] grid-cols-2"][pics.length - 1] ?? "grid-cols-3")}>{pics.slice(0, 3).map((w) => <span key={w.id} className="lying relative aspect-square overflow-hidden rounded-[3px] border-[6px] border-paper bg-bed"><Image src={w.image!} alt={w.title} fill loading="eager" unoptimized className="object-cover" /></span>)}</div>}
        <div className="lying rounded-[3px] bg-paper p-5 text-ink sm:p-6">
          <p className="font-text text-xl leading-snug">{s.headline}</p>
          {s.study?.confirmed && <p className="mt-2 text-sm"><Studies s={s.study} /></p>}
          <p className="mt-2 text-sm">{s.suburb}, {s.state}. {AVAILABLE[s.availability]}. Projects from {moneyShort(s.minimumProjectCents)}.</p>
          <ul className="mt-5 border-t border-line text-sm">{services.map((x) => <li key={x.id} className="flex justify-between gap-6 border-b border-line py-3"><b>{x.title}</b><span className="figures whitespace-nowrap">{moneyShort(x.priceCents)}{x.pricing === "hourly" && " an hour"}</span></li>)}</ul>
          {pics.length < work.length && <p className="mt-4 text-sm text-ash">{work.length - pics.length === 1 ? "One more piece is" : `${work.length - pics.length} more pieces are`} shown as a link.</p>}
        </div>
      </div>
      <Agree by="sending this" also="the work shown is yours to show and that you are 18 or older" className="mt-5 max-w-prose text-sm" />
      {!confirmed && <Notice className="mt-7" title="Confirm your email first"><ConfirmFirst email={email} /></Notice>}
      <div className="mt-7"><SendForReview disabled={!confirmed} /></div>
    </>
  );
}
