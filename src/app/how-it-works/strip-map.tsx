import Link from "next/link";
import { POLICY } from "@/config";
import { cx } from "@/lib/cx";
import { count } from "@/lib/format";

const WAYS = [
  { ask: "Only have an idea, or a broken part?", href: "/brief", go: "Get it designed", title: "A designer draws it", text: "Describe it and add photos. Designers who do that kind of work each send you a set price. You choose one, look over their files and approve them once they are right." },
  { ask: "Have a 3D file?", href: "/upload", go: "Upload it", title: "We measure it", text: "We check the model for faults, then run it through a slicer, the software that tells a printer what to do. That is where the printing time and the plastic in your price come from." },
  { ask: "Found a design here?", href: "/designs", go: "Browse the library", title: "It is ready to print", text: "Everything you can order from the library has been through that same check, and its licence lets us sell you a print." },
];

/* The painted centre line. Backgrounds, so the road needs no markup of its own. */
const LINE = "repeating-linear-gradient(to bottom, #fff 0 22px, transparent 22px 46px)", ACROSS = "repeating-linear-gradient(to right, transparent 0 5px, #fff 5px 14px, transparent 14px 19px)";
const COLS = "md:grid md:grid-cols-[19rem_4.5rem_minmax(0,36rem)] md:gap-x-10";

/** A strip map: one road down the page, side roads where people join it, and the stops everybody shares. */
export function StripMap({ hoursToAnswer }: { hoursToAnswer: number }) {
  const stops = [
    { when: "Before you pay", title: "You see the whole price", text: "Printing, plastic and delivery, who we would send it to and when to expect it. Change the plastic, the colour or how many, and the price changes with you. You do not need an account." },
    { when: `Within ${count(hoursToAnswer, "hour")}`, title: "A maker near you takes the job", text: "We ask the nearest one whose printer, plastic and queue suit your part. If they pass or do not answer, we ask the next nearest." },
    { when: "By the date you were shown", title: "It is printed, then posted or collected", text: "Your order page says when printing starts and when it is on its way, with the tracking number if there is one. If you are collecting, it gives you the address." },
    { when: `${count(POLICY.daysToCheck, "day")} to look it over`, title: "You check it", text: "Tell us it is right, or report a problem. If you say nothing, we take it that all is well." },
    { when: "Then", title: "The maker is paid", text: "Not before you have had the chance to hold the thing in your hand." },
  ];
  return (
    <div className="relative">
      <span aria-hidden className="absolute -top-14 bottom-0 left-0 w-10 bg-ink md:-top-20 md:left-[21.5rem] md:w-[4.5rem]" style={{ backgroundImage: LINE, backgroundSize: "4px 100%", backgroundPosition: "center", backgroundRepeat: "no-repeat" }} />
      <ol className="relative">
        {WAYS.map((w) => (
          <li key={w.href} className={cx("pb-14 pl-[4.25rem] md:pb-20 md:pl-0", COLS)}>
            <div className="relative self-start">
              <span aria-hidden className="absolute top-1/2 right-full h-8 w-7 -translate-y-1/2 bg-ink md:right-auto md:left-full md:h-11 md:w-10" style={{ backgroundImage: ACROSS, backgroundSize: "100% 4px", backgroundPosition: "center", backgroundRepeat: "no-repeat" }} />
              <div className="sign relative px-6 py-5"><p className="text-xl leading-tight font-extrabold tracking-tight">{w.ask}</p><Link href={w.href} className="mt-2 inline-block font-bold underline after:absolute after:inset-0 hover:decoration-[3px]">{w.go}</Link></div>
            </div>
            <span aria-hidden className="hidden md:block" />
            <Text title={w.title} text={w.text} />
          </li>
        ))}
        {stops.map((s, i) => {
          const last = i === stops.length - 1;
          return (
            <li key={s.title} className={cx("relative pl-[4.25rem] md:pl-0", last ? "pb-6" : "pb-12 md:pb-16", COLS)}>
              <p className="figures text-sm font-bold md:pt-1 md:text-right md:text-lg">{s.when}</p>
              {last
                ? <span aria-hidden><span className="absolute top-5 bottom-0 left-0 w-10 bg-road md:left-[21.5rem] md:w-[4.5rem]" /><span className="absolute -top-3 -left-3 size-16 rounded-full border-[10px] border-ink bg-paper md:-top-7 md:left-[20.75rem] md:size-24 md:border-[14px]" /></span>
                : <span aria-hidden className="absolute top-0 left-1 size-8 rounded-full border-[7px] border-paper bg-ink outline-4 outline-ink md:static md:mx-auto md:size-10 md:border-[9px]" />}
              <Text title={s.title} text={s.text} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const Text = ({ title, text }: { title: string; text: string }) => <div className="mt-3 md:mt-0"><h2 className="text-xl md:text-2xl">{title}</h2><p className="prose mt-2">{text}</p></div>;
