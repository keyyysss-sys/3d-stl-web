import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { BRAND, LEGAL, POLICY } from "@/config";
import { count } from "@/lib/format";
import { atSupabase } from "@/server/db/address";
import { env } from "@/server/env";
import { PageHead } from "@/ui/bits";
import { Blank, Clauses, Contact, DraftNotice, type Clause } from "@/ui/clauses";

export const metadata: Metadata = { title: "Privacy", description: `What ${BRAND.name} knows about you, who else sees it, what a computer decides, and how long we keep it.` };

export default function Page() {
  return (
    <div className="wrap pb-20 md:pb-28">
      <PageHead title="What we know about you, and who else sees it">Enough to make your part and get it to you. We do not sell it, show you ads, or let other companies follow you around this site.</PageHead>
      <Suspense fallback={<div className="hold h-[60rem]" />}><Policy /></Suspense>
    </div>
  );
}

const Rows = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="border-t border-line">{rows.map(([k, v]) => <div key={k} className="border-b border-line py-3"><dt className="font-main text-base font-bold">{k}</dt><dd className="mt-0.5">{v}</dd></div>)}</dl>;

/**
 * Describes what the code does, not what a template says. The companies listed are the ones switched on in this
 * deployment. If you change what is stored, shared, decided by a program or kept, change this page in the same commit.
 */
async function Policy() {
  await io();
  const e = env(), days = POLICY.keepUnusedDays;
  const companies: [string, ReactNode][] = [
    ...(e.PAYMENTS === "stripe" ? [["Stripe", "Takes card payments and pays makers and designers. Your card number goes straight to Stripe and never to us. Makers and designers also give Stripe their identity and bank details."] as [string, ReactNode]] : []),
    ...(e.RESEND_API_KEY ? [["Resend", "Delivers our emails, so it handles your email address and what each email says."] as [string, ReactNode]] : []),
    ...(e.AUSPOST_API_KEY ? [["Australia Post", "Gives us postage prices. It gets two postcodes and the size and weight of the parcel."] as [string, ReactNode]] : []),
    ...(atSupabase(e.DATABASE_URL) || atSupabase(e.S3_ENDPOINT) ? [["Supabase", `Keeps our ${[atSupabase(e.DATABASE_URL) && "database", atSupabase(e.S3_ENDPOINT) && "files"].filter(Boolean).join(" and ")}${`${e.DATABASE_URL} ${e.S3_REGION}`.includes("ap-southeast-2") ? " in Sydney" : ""}, so what we store about you is stored there.`] as [string, ReactNode]] : []),
    ["Our hosting company", "Runs the computers the site sits on."],
  ];
  const items: Clause[] = [
    { id: "collect", title: "What we collect, and why", body: <Rows rows={[
      ["When you make an account", "Your name, your email and a password. The password is stored scrambled, so nobody here can read it."],
      ["When you order", "Your name, email and delivery address. We need them to make your part, send it and tell you how it is going. If you tick a box at the payment step, we also send one reminder when you do not finish. Every reminder has a link that stops them."],
      ["When you ask designers or makers for a price", "What you tell them, and for a designer your first name. You can ask us to email you when somebody answers, and only then do we need your email."],
      ["When you look for somebody near you", "Your suburb. If you press “Use my location”, your browser sends us a position rounded to about a kilometre, and we keep only the suburb it falls in."],
      ["When you upload or write something", "Your 3D files and photos, and what you put in briefs, messages, reviews and problem reports."],
      ["When you work with us", "Makers give us a street address, their printers and their prices. Anybody who works with us can say what they are into, or leave it out. They can also let their device tell us exactly where the printer is, which we only use to work out distances. Designers give us a profile and examples of their work. Those who are studying can add their course, their school and a school email, which we use to check it and to ask again once a year. An ABN is optional."],
      ["While you use the site", <>The internet address and browser you signed in from, which helps us spot somebody else using your account. For two weeks at most we count how much each internet address sends and tries, so that no program can wear the site out. We also count which steps people reach, such as “saw a price”, under a random number that is not linked to your name.</>],
    ]} /> },
    { id: "sees", title: "Who sees what", body: <Rows rows={[
      ["A maker we ask for a price, or offer your order", "Your suburb and the model, so they can decide, and your first name once there is an order. If the job does not go to them, they can no longer open the model."],
      ["The maker who takes it", "Your full name and delivery address as well, if they are posting it. They lose the address and the model when the order is finished or moves to somebody else. If you report a problem later, they can open the model again until it is settled."],
      ["Designers you send a brief to", "Your first name, the brief and its files. Never your email or address. Once you hire one, the others can no longer open the files. The one you hired can until the project is finished, and while a problem you report is being settled."],
      ["Somebody you write to", "Your messages and any files you add to them. Those stay in the conversation."],
      ["Anyone visiting the site", <>Reviews, signed with your first name and one initial. For makers and designers: the page they wrote, with the name they go by, their suburb, what they are into, and their prices. Makers also get a point on the map, moved by a few hundred metres. Students also show their course, their school and the part of their school email after the @. Nothing else about you.</>],
      ["A customer collecting from a maker", "The maker’s street address, after they have paid and the maker has accepted."],
      ["Our staff", "Orders, messages, files and account details, so they can help and sort out problems. What they change is recorded."],
      ["The tax office", "If you earn money here, whatever the law makes us report. That can be your name, address, email, ABN and what you were paid."],
      ["The police and courts", "Only what the law makes us hand over, or what we have to report."],
    ]} /> },
    { id: "companies", title: "Companies that help us", body: <><p>Each of these gets only what it needs to do its job:</p><Rows rows={companies} /><p>Some of them store or look at data outside Australia, mostly in the United States.</p></> },
    { id: "computer", title: "What a computer decides", body: <>
      <p>Some decisions here are made by a program, with no person involved. These are the ones that could matter to you.</p>
      <Rows rows={[
        ["Which maker is offered a job", "The nearest one whose printer, plastic, delivery options and queue suit it. The program uses the maker’s location, printers, stock, working days and open jobs, and the customer’s location. It does not look at reviews, at what anybody is into, or at who anybody is."],
        ["Which designer is listed first", "Students whose school email we have confirmed. After that, whoever can start soonest, then whoever has the best reviews. When you choose who sees a brief, people who do that kind of work come before everybody else."],
        ["What a print costs", "Worked out from the model, the settings you pick and the maker’s own rates. The only thing about you that changes it is where it is going."],
        ["When a job moves on", `If a maker does not answer within ${count(e.MAKER_RESPONSE_HOURS, "hour")}, it goes to somebody else. For a price worked out by hand, we ask another maker as well after ${count(POLICY.askHours, "hour")}.`],
        ["When an order is finished", `If nobody reports a problem, it finishes ${count(POLICY.daysToCheck, "day")} after it arrives, or ${count(POLICY.daysPastArrival, "day")} after it was due if nobody tells us it came. Then the maker is paid. A design counts as approved ${count(POLICY.designReviewDays, "day")} after it is sent.`],
      ]} />
      <p>People, not programs, decide who can sell here, whose account is suspended, what happens to a problem you report, and which reviews and designs come down.</p>
    </> },
    { id: "cookies", title: "Cookies", body: <>
      <p>Five, all ours. The site does not work properly without them, and none of them follows you anywhere else.</p>
      <ul>
        <li>One keeps you signed in, for up to 30 days.</li>
        <li>One gives your browser a random number, so your uploads, prices, briefs, bag and saved things are still there if you have no account. It lasts a year.</li>
        <li>One says that this browser has only looked around so far. It goes when you do something, such as upload a file.</li>
        <li>One remembers your suburb for a year.</li>
        <li>One lets this browser open an order, a brief or a price from the private link in an email. It lasts six months.</li>
      </ul>
      {e.PAYMENTS === "stripe" && <p>You pay on Stripe’s own page, which sets its own cookies.</p>}
    </> },
    { id: "keep", title: "How long we keep things", body: <ul>
      <li>A price or an account you delete: straight away. The files that went with it, unless an order needs them: within two days.</li>
      <li>Uploads, prices, briefs you hired nobody for and unfinished payments: deleted once they have been quiet for {count(days, "day")}.</li>
      <li>What you saved for later without an account: about 13 months.</li>
      <li>Where a student studies and their school email: until they tell us they have finished, or close their account. If they never confirm it, or do not confirm it again after a year, it goes {count(days, "day")} later.</li>
      <li>Orders and payments: at least five years, because tax law asks businesses to keep records that long.</li>
      <li>Messages and files on an order or a design project: as long as the order itself, in case you want another one or something fails.</li>
      <li>What our emails said: one year. After that we only keep that they were sent.</li>
      <li>Counts of which steps people reached: about 13 months.</li>
      <li>Your account: until you delete it.</li>
    </ul> },
    { id: "safe", title: "How we look after it", body: <p>Everything travels over an encrypted connection. Your files are private: each one can be opened only by you, the maker or designer working on it, and our staff. If something goes wrong that could seriously harm you, we will tell you and the Office of the Australian Information Commissioner.</p> },
    { id: "ask", title: "See it, fix it, delete it", body: <>
      <p>On <Link href="/account/settings" className="link">your settings page</Link> you can change your name, email and password, download everything we hold about you, and delete your account. If you have no account, or want something else corrected, write to <Contact />.</p>
      <p>You have the same rights here wherever you live: to know what we hold, to have a copy, to have it corrected or deleted, and to be treated no worse for asking. Somebody else can ask for you if you tell us they may. We confirm within ten working days that your request arrived, and answer it within 30 days. We check first that it really comes from you.</p>
      <p>We have to keep some records, such as who was paid what. When you delete your account they stay without your name, email or street address. If we paid you, your business name and ABN stay with them. If we suspended you as a maker or designer, we keep the name and ABN you worked under, so that we notice when you join again. Backups made before that still hold your details until they are deleted.</p>
      <p>We do not sell what we know about you, and we do not share it with anybody for advertising. So there is nothing to opt out of.</p>
    </> },
    { id: "children", title: "Children", body: <p>This site is for adults. You have to be 18 or older to make an account, to order or to sell. If a child has given us something about themselves, write to <Contact /> and we will delete it.</p> },
    { id: "complain", title: "If you are not happy", body: <p>Tell us first, at <Contact />, and give us 30 days to put it right. If we do not, you can <a href="https://www.oaic.gov.au/privacy/privacy-complaints" className="link">complain to the Office of the Australian Information Commissioner</a>. It is free.</p> },
    { id: "who", title: "Who we are", body: <p>{BRAND.name} is run by <Blank value={LEGAL.name} what="business name" />, ABN <Blank value={LEGAL.abn} what="ABN" />, at <Blank value={LEGAL.address} what="postal address" />. If we change this page in a way that matters, we will email everyone with an account before it takes effect.</p> },
  ];
  return <><DraftNotice className="mb-10" /><Clauses items={items} /></>;
}
