import type { Metadata } from "next";
import Link from "@/ui/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { BRAND, POLICY } from "@/config";
import { count } from "@/lib/format";
import { PageHead } from "@/ui/bits";
import { Clauses, Contact, DraftNotice, type Clause } from "@/ui/clauses";

export const metadata: Metadata = { title: "Refunds", description: `When you get your money back from ${BRAND.name}, how much, and how to ask for it.` };

const RIGHTS = "https://www.accc.gov.au/consumers/problem-with-a-product-or-service-you-bought/repair-replace-refund-cancel";

export default function Page() {
  return (
    <div className="wrap pb-20 md:pb-28">
      <PageHead title="Refunds">When you get your money back, how much, and how to ask for it.</PageHead>
      <Suspense fallback={<div className="hold h-[48rem]" />}><Refunds /></Suspense>
    </div>
  );
}

/** Says what the code does (src/server/orders/customer.ts, src/server/requests). If you change who may cancel or what is paid back, change this page in the same commit. */
async function Refunds() {
  await io();
  const items: Clause[] = [
    { id: "before", title: "Before printing starts", body: <p>Cancel on your order page. You get everything back, postage included, and nobody asks you why.</p> },
    { id: "after", title: "After printing starts", body: <p>A print is made for you alone and cannot be sold to somebody else. So once it is being printed we do not refund it just because you changed your mind. If something is wrong with it, read on.</p> },
    { id: "wrong", title: "Something is wrong with it", body: <>
      <p>It broke, it is not what you ordered, it does not do what we or the maker said it would, or it never came. Open your order, choose “Report a problem”, and tell us what happened. Photos help. It does not matter that you already said it was fine, or that it has been a while.</p>
      <p>A person on our team looks at it. The maker is not paid until it is settled. If the problem is a big one, you choose between your money back and a new print. If it is a small one, the maker may put it right first, at no cost to you.</p>
    </> },
    { id: "nobody", title: "Nobody can make it", body: <p>If no maker can take your order at the price you paid, you can wait for one or cancel. When you cancel you get everything back.</p> },
    { id: "design", title: "Design projects", body: <>
      <p>A designer starts work when you pay, so you cannot cancel a project yourself. If you need to stop, tell the designer. If you cannot agree, report a problem and we decide what is fair for the work that was done.</p>
      <p>If the designer cannot finish, you get everything back. If the files are not what the quote said, ask for changes first, then report a problem. You have {count(POLICY.designReviewDays, "day")} to look at the files before the designer is paid, and you can still report a problem after that.</p>
    </> },
    { id: "how", title: "How the money comes back", body: <p>To the card you paid with. We send it as soon as you cancel, or as soon as we have decided. Banks usually take 5 to 10 days to show it. If your card was closed in the meantime, we arrange it with you another way.</p> },
    { id: "ask", title: "How to ask", body: <p>On your order page. The link to it is in every email about your order, and you do not need an account. If you cannot find it, write to <Contact />.</p> },
    { id: "rights", title: "Your rights stay yours", body: <p>Things you buy in Australia come with guarantees that nobody can take away. Nothing on this page limits them. <a href={RIGHTS} className="link">The ACCC explains when you can ask for a repair, a replacement or a refund</a>. If you are not happy with what we decide, tell us, and you can also go to the consumer protection office of your state. The <Link href="/terms" className="link">terms</Link> say the rest.</p> },
  ];
  return <><DraftNotice who={false} className="mb-10" /><Clauses items={items} /></>;
}
