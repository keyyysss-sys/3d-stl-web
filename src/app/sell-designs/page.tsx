import type { Metadata } from "next";
import Link from "@/ui/link";
import { Suspense, type ReactNode } from "react";
import { getViewer } from "@/server/auth/viewer";
import { categories, licences } from "@/server/public";
import { PageHead } from "@/ui/bits";
import { ListForm } from "./list-form";

export const metadata: Metadata = { title: "List your own designs", description: "Put a model you drew on the site and people around Australia can have it printed near them." };

export default function Page() {
  return (
    <div className="wrap pb-24">
      <PageHead title="List a design you drew">People find it, see a real price, and have it printed by a maker near them. You keep the copyright and your name stays on it.</PageHead>
      <dl className="grid gap-x-12 gap-y-6 border-y-[3px] border-ink py-7 md:grid-cols-3">
        <Fact title="We do not pay royalties yet">The buyer pays the maker for printing, and nothing from that goes to you. If you want to earn from design work, <Link href="/offer-design" className="link">offer design services</Link>.</Fact>
        <Fact title="What you do get">A listing with your name on it and a link to your own page. You post nothing and answer no orders. Take it down whenever you like.</Fact>
        <Fact title="What we check">That the file reads and prints, that the picture shows the same thing, and that it is yours to list. We refuse anything on the <Link href="/prohibited" className="link">list of things we will not print</Link>.</Fact>
      </dl>
      <section id="list" aria-labelledby="yours" className="mt-14 scroll-mt-6">
        <h2 id="yours" className="mb-8 text-2xl">Your design</h2>
        <Suspense fallback={<div className="hold h-[60vh]" />}><Start /></Suspense>
      </section>
    </div>
  );
}

const Fact = ({ title, children }: { title: string; children: ReactNode }) => <div><dt className="text-lg font-extrabold tracking-tight">{title}</dt><dd className="mt-1.5">{children}</dd></div>;

/** Said from the creator's side. The licence rows in the database are written for buyers. */
const MEANS: Record<string, [string, string]> = {
  authorised: ["Print it through this site only", "A maker can open the file when we offer them a job for it, and our staff can when they check it. Nobody else can."],
  "cc-by": ["Do anything, with credit (CC BY)", "Print it, change it and sell it, as long as they credit you."],
  "cc-by-sa": ["Do anything, with credit, and share alike (CC BY-SA)", "The same, and changed versions must carry the same licence."],
  "cc-by-nd": ["Print and sell it unchanged, with credit (CC BY-ND)", "Nobody may publish a changed version."],
  cc0: ["Do anything at all (CC0)", "You give up your rights in it, and nobody has to credit you."],
};

async function Start() {
  const { user } = await getViewer();
  if (!user) return (
    <div className="border-y-2 border-ink py-9">
      <p className="max-w-prose">You need an account to list a design, so your name stays with it and you can take it down later.</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3"><Link href="/sign-up?next=/sell-designs%23list" className="btn btn-go">Create an account</Link><Link href="/sign-in?next=/sell-designs%23list" className="link font-bold">Sign in</Link></div>
    </div>
  );
  const [cats, all] = await Promise.all([categories(), licences()]);
  return (
    <>
      <ListForm name={user.name} categories={cats.map(({ id, name }) => ({ id, name }))} licences={Object.keys(MEANS).filter((id) => all.some((l) => l.id === id)).map((id) => ({ id, name: MEANS[id][0], say: MEANS[id][1] }))} />
      <p className="mt-10 max-w-2xl border-t border-line pt-5 text-sm text-ash">Is it published elsewhere under a non-commercial licence? If you own it, you can still allow paid prints here by choosing the first option. That does not change the licence on your other pages.</p>
    </>
  );
}
