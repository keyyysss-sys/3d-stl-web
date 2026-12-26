import { describeError } from "@/lib/describe-error";
import { money } from "@/lib/format";
import { ourBalance, sweeps } from "@/server/payments/balance";
import { paymentMode } from "@/server/payments/driver";
import { Notice } from "@/ui/bits";

const Payouts = () => <a className="link" target="_blank" rel="noreferrer noopener" href="https://dashboard.stripe.com/settings/payouts">Settings, then Payouts</a>;

/** What is in our Stripe balance, and how much of it can go to our own bank without leaving anyone unpaid. */
export async function OurBalance() {
  const mode = paymentMode();
  if (mode !== "stripe") return <p className="border-y border-line py-6 text-ash">{mode === "simulated" ? "Payments on this site are pretend, so there is no real balance." : "Payments are switched off, so there is no balance."}</p>;
  const b = await ourBalance().catch((e) => void console.error(JSON.stringify({ level: "warn", msg: "could not read our Stripe balance", error: describeError(e) })));
  if (!b) return <Notice>Stripe did not answer, so we cannot show the balance. Reload the page to ask again.</Notice>;
  const figures: [string, number][] = [["In Stripe now", b.readyCents + b.clearingCents], ["Set aside", b.heldCents], ["Yours to take out", b.spareCents]];
  return (
    <>
      <div className="grid gap-4 empty:hidden">
        {sweeps(b) && (
          <Notice tone="problem" title="Stripe is sending this money to your bank by itself">
            Part of it belongs to makers, designers and customers. Once it has gone, we cannot pay them. In Stripe, open <Payouts /> and choose manual payouts. After that, send yourself only what is yours to take out.
          </Notice>
        )}
        {b.shortCents > 0 && <Notice tone="problem" title={`Stripe holds ${money(b.shortCents)} less than we owe`}>Some payments to makers and some refunds will fail until more sales come in. Leave this balance where it is until then.</Notice>}
      </div>
      <dl className="grid gap-x-8 gap-y-6 pt-6 sm:grid-cols-3">{figures.map(([k, cents]) => <div key={k}><dt className="text-sm text-ash">{k}</dt><dd className="text-2xl font-extrabold tracking-tight">{money(cents)}</dd></div>)}</dl>
      <p className="mt-4 max-w-prose text-sm text-ash">
        Set aside is what customers paid for orders that are not finished, and what we still have to pay makers, designers and customers.
        {b.clearingCents > 0 && ` ${money(b.clearingCents)} of the balance is still clearing, so it cannot be used yet.`}
        {!b.live && " This is Stripe’s test mode, so none of it is real money."}
      </p>
      {!b.sweep && <p className="mt-2 max-w-prose text-sm">We could not check whether Stripe sends this money to your bank by itself. In Stripe, open <Payouts /> and make sure it is set to manual.</p>}
    </>
  );
}
