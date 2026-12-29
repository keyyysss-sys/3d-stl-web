import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { BRAND, LEGAL, POLICY } from "@/config";
import { count } from "@/lib/format";
import { env } from "@/server/env";
import { PageHead } from "@/ui/bits";
import { Blank, Clauses, Contact, DraftNotice, type Clause } from "@/ui/clauses";

export const metadata: Metadata = { title: "Terms", description: `What you can expect from ${BRAND.name}, its makers and its designers, and what they can expect from you.` };

export default function Page() {
  return (
    <div className="wrap pb-20 md:pb-28">
      <PageHead title="Terms">What you can expect from us, from makers and from designers, and what we all expect from you. Using the site means you agree to this.</PageHead>
      <Suspense fallback={<div className="hold h-[60rem]" />}><Terms /></Suspense>
    </div>
  );
}

/** Every number here is read from the settings the code runs on, so the promise and the behaviour cannot drift apart. */
async function Terms() {
  await io();
  const e = env(), fee = `${e.PLATFORM_FEE_BPS / 100}%`, answer = count(e.MAKER_RESPONSE_HOURS, "hour"), check = count(POLICY.daysToCheck, "day"), review = count(POLICY.designReviewDays, "day");
  const items: Clause[] = [
    { id: "who", title: "Who is who", body: <>
      <p>{BRAND.name} is run by <Blank value={LEGAL.name} what="business name" />, ABN <Blank value={LEGAL.abn} what="ABN" />. We run the site, match jobs to people, take payments and help when something goes wrong.</p>
      <p>Makers own the printers and do the printing. Designers draw the parts. They run their own work and are not our employees. When a maker accepts your order, or a designer starts your project, they agree with you to do that job well.</p>
    </> },
    { id: "account", title: "Using the site", body: <>
      <p>You have to be 18 or older to make an account, to order or to sell here. If you are younger, a parent or guardian can order for you. You can order without an account.</p>
      <p>Give us details that are true, keep your password to yourself, and tell us if you think somebody else is using your account. You can delete it yourself on your settings page once your orders and jobs are finished.</p>
    </> },
    { id: "price", title: "Prices and paying", body: <>
      <p>Prices are in Australian dollars and include GST where the maker or designer is registered for it. You see the price of the work and the price of delivery separately, before you pay. You pay by card when you order.</p>
      <p>A price is good for {count(POLICY.quoteDays, "day")}, or until the maker behind it changes their rates or stops taking orders. You always see the current price before you pay.</p>
    </> },
    { id: "made", title: "Who makes it", body: <p>We offer your order to the maker you chose, or the nearest one who can make it. They have {answer} to answer. If they cannot take it, we offer it to others who can, and tell you. You never pay more than you agreed. If nobody can do it for that price, you can wait or have all your money back.</p> },
    { id: "dates", title: "Dates and delivery", body: <p>Dates are estimates, worked out from the maker’s queue, their working days, public holidays and the carrier’s own times. They are not guarantees. If a parcel does not turn up, report it from your order page and we will sort it out with the maker.</p> },
    { id: "cancel", title: "Cancelling", body: <><p>You can cancel a print for a full refund until printing starts. Prints are made for you, so after that we do not refund one just because you no longer want it.</p><p>A designer starts work when you pay, so you cannot cancel a design project yourself. Tell the designer if you need to stop. If you cannot agree, report a problem and a person on our team will decide what is fair.</p><p>The <Link href="/refunds" className="link">refunds page</Link> has all of this in one place.</p></> },
    { id: "check", title: "Checking your order", body: <>
      <p>You have {check} after a print arrives, or {review} after a designer sends files, to check it and tell us it is right. If you say nothing, we take it as right and pay the maker or designer. If nobody tells us that a parcel arrived, we do that {count(POLICY.daysPastArrival, "day")} after it was due. You can still report a problem later.</p>
      <p>When you report a problem, nobody is paid until it is settled. A person on our team looks at what you both say and decides what is fair, from no refund up to a full one.</p>
    </> },
    { id: "rights", title: "Your rights as a consumer", body: <p>Goods and services in Australia come with guarantees that nobody can take away, including that they are fit for purpose and match their description. Nothing in these terms limits those rights. <a href="https://www.accc.gov.au/consumers/buying-products-and-services/consumer-rights-and-guarantees" className="link">The ACCC explains what they are</a>.</p> },
    { id: "files", title: "Your files and photos", body: <p>They stay yours. You let us, and the maker or designer on your job, copy and use them to price, design, make and support your order, and for nothing else. By uploading a file you promise that you are allowed to have it printed.</p> },
    { id: "designs", title: "Who owns a design made for you", body: <>
      <p>Whatever the designer’s quote says. If it says nothing, the designer keeps the copyright and you can use, change and print the files for good, for yourself or for your business. That permission starts when you approve the files.</p>
      <p>The quote also says how many rounds of changes are included. Once they are used, you need to agree on more with the designer. A designer who cannot finish can hand the project back, and you are refunded in full.</p>
    </> },
    { id: "listing", title: "Listing your own designs", body: <p>You keep the copyright and choose the licence. You promise that you drew it or have permission to list it. We check each design before it appears. We do not pay you when somebody orders a print of it. You can take it down at any time, and prints that are already ordered will still be made.</p> },
    { id: "makers", title: "If you are a maker", body: <ul>
      <li>Describe your printers as they are, and only accept jobs you can do well and on time.</li>
      <li>Print from the project we give you, with the settings the price came from.</li>
      <li>If a print is not right, print it again or talk to the customer about it. The price covers good parts, however many tries it takes.</li>
      <li>Use a customer’s name, address and model only for their order. Delete your copies when it is finished.</li>
      <li>We keep {fee} of the printing price and nothing from postage. You are paid when the order finishes.</li>
    </ul> },
    { id: "designers", title: "If you are a designer", body: <ul>
      <li>Quote a price and a date you can keep, and say in the quote what the customer gets.</li>
      <li>If you cannot take a brief, pass on it. After {count(POLICY.designerDays, "day")} without an answer we suggest that the customer asks somebody else.</li>
      <li>Send work that is your own or that you have the right to use, with at least one file that can be printed.</li>
      <li>Keep a customer’s brief, photos and files to yourself, and delete your copies when the project is finished.</li>
      <li>We list students first. Only say you are studying while you are, and only confirm it with your own school email.</li>
      <li>We keep {fee} of your price. You are paid when the customer approves the files, or {review} after you send them if they say nothing.</li>
    </ul> },
    { id: "tax", title: "Tax, insurance and permits", body: <p>Makers and designers look after their own. The law may require us to report what you earn here to the Australian Taxation Office.</p> },
    { id: "fair", title: "Playing fair", body: <p>Do not ask for, print or draw anything on the <Link href="/prohibited" className="link">list of things we will not print</Link>. Write honest reviews. Pay through the site: we cannot help with money that changed hands somewhere else.</p> },
    { id: "stepin", title: "When we step in", body: <p>We can put an order on hold, cancel and refund it, take down a listing or a review, or suspend a maker or designer if we think these terms or the law have been broken, or that somebody could be hurt. We will say why, unless the law stops us, and you can ask us to look again at <Contact />.</p> },
    { id: "liability", title: "What we are responsible for", body: <p>We are responsible for running the site with care and for moving your money correctly. We cannot promise that the site will always be up or that there will be a maker for every part. We do not test prints for strength or safety. We are not responsible for losses that none of us could have expected. None of this limits <a href="#rights" className="link">your rights as a consumer</a>.</p> },
    { id: "change", title: "Changes, and which law applies", body: <p>If we change these terms in a way that matters, we will email everyone with an account before it takes effect. An order follows the terms from the day it was placed. The law of <Blank value={LEGAL.law} what="state or territory" /> applies.</p> },
  ];
  return <><DraftNotice className="mb-10" /><Clauses items={items} /></>;
}
