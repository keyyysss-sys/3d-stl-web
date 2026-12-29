import Link from "./link";

const Out = ({ href, children }: { href: string; children: string }) => <Link href={href} target="_blank" className="link">{children}<span className="sr-only"> (opens a new tab)</span></Link>;
/**
 * What pressing the button beside it means, said before anybody presses. The links open a new tab, because somebody who is halfway through
 * a form would lose what they typed. `also` is what they promise on top.
 */
export const Agree = ({ by, also, refunds, className = "mt-3 text-sm text-ash" }: { by: string; also?: string; refunds?: boolean; className?: string }) => (
  <p className={className}>By {by} you agree to the <Out href="/terms">terms</Out>{refunds && <> and the <Out href="/refunds">refund rules</Out></>}{also && `, and say that ${also}`}. The <Out href="/privacy">privacy page</Out> says who sees your details.</p>
);
