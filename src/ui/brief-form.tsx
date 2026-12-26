"use client";

import { sendBrief } from "@/app/actions/briefs";
import { Choices, Form, MoneyField, SelectField, Submit, TextArea, TextField } from "./form";
import { FilesField } from "./drop";
import { KIND, URGENCY } from "./words";

type Props = { fix?: boolean; words: string | null; specialisationId: string | null; kinds: { id: string; name: string }[]; ask: { id: string; name: string } | null; service: string | null; who: { name: string; email: string } | null };

const short = (q: string) => { const s = q.replace(/\s+/g, " ").replace(/^(i|we)\s+(need|want|would like|'d like|am looking for)\s+(somebody|someone|a person)?\s*(to)?\s*/i, "").replace(/[.?!]+$/, "").slice(0, 88); return s ? s[0].toUpperCase() + s.slice(1) : ""; };

/** One page, no account. Only what a designer needs to give a price. */
export function BriefForm({ fix, words, specialisationId, kinds, ask, service, who }: Props) {
  return (
    <Form action={sendBrief} className="grid gap-7">
      {ask && <input type="hidden" name="designerIds" value={ask.id} />}
      <TextField label={fix ? "What broke?" : "What do you need?"} name="title" defaultValue={service ?? (words ? short(words) : "")} maxLength={90} placeholder={fix ? "e.g. Dishwasher basket wheel" : "e.g. Phone mount for a pram handle"} />
      {fix ? (
        <>
          <FilesField label="Photos of the part" purpose="photo" accept="image/*" max={8} hint="Three or more is best: the whole thing, the break, and one flat on with a ruler or tape measure beside it." />
          <TextArea label="What does it do, and how did it break?" name="description" rows={4} maxLength={6000} hint="Say what it attaches to and what pushes or pulls on it." />
          <Choices legend="Do you still have it?" name="kind" defaultValue="repair" columns="sm:grid-cols-2" options={[{ value: "repair", label: "It is broken or missing pieces", note: "The designer works out what is gone" }, { value: "reverse_engineer", label: "I have a whole one to copy", note: "For spares, or parts no longer sold" }]} />
          <div className="grid gap-7 sm:grid-cols-2">
            <TextField label="What did it come off?" name="productModel" optional maxLength={160} placeholder="e.g. Bosch SMS4 dishwasher" hint="Brand and model number, if you can find it." />
            <TextField label="Sizes you can measure" name="measurements" optional maxLength={1000} placeholder="e.g. 42 mm across, 6 mm hole" hint="Millimetres. A cheap set of calipers helps." />
          </div>
          <FilesField label="Drawings or 3D files" purpose="attachment" max={5} optional />
          <input type="hidden" name="specialisationId" value={specialisationId ?? "replacement"} />
        </>
      ) : (
        <>
          <TextArea label="Tell a designer about it" name="description" rows={6} maxLength={6000} hint="What it is for, what it has to fit, and roughly how big it is." defaultValue={words && short(words) !== words ? words : ""} />
          <FilesField label="Photos, sketches or 3D files" purpose="attachment" max={10} optional hint="A photo of a pencil sketch is fine. So is a link in the description above." />
          <div className="grid gap-7 sm:grid-cols-2">
            <SelectField label="Kind of job" name="kind" defaultValue="design" hint="Starting fresh or changing something?" options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} />
            <SelectField label="Kind of designer" name="specialisationId" defaultValue={specialisationId ?? "custom"} options={kinds.map((k) => ({ value: k.id, label: k.name }))} hint="Pick the closest. It sorts who we show you." />
          </div>
        </>
      )}
      <div className="grid gap-7 sm:grid-cols-2">
        <SelectField label="When do you need it?" name="urgency" defaultValue="month" hint="Some designers charge more for a rush." options={Object.entries(URGENCY).map(([value, label]) => ({ value, label }))} />
        <MoneyField label="Rough budget" name="budgetCents" optional hint="For the design work. Printing is priced separately." />
      </div>
      <div className="grid gap-7 border-t-2 border-ink pt-7 sm:grid-cols-2">
        <TextField label="Your name" name="name" autoComplete="name" defaultValue={who?.name} hint="Designers see your first name only." />
        <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={who?.email} hint="Where quotes go. Designers do not see it." />
      </div>
      <div>
        <Submit busy="Saving your brief" className="w-full sm:w-auto">{ask ? `Send to ${ask.name}` : "Choose who to ask"}</Submit>
        <p className="mt-3 text-sm text-ash">{ask ? "You can add more designers on the next page. " : "Nothing is sent until you pick designers on the next page. "}It is free to ask, and you only pay if you accept a quote.</p>
      </div>
    </Form>
  );
}
