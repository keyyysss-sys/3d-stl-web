"use client";

import { useState } from "react";
import { saveProfile } from "@/app/actions/making";
import { Choices, Form, SelectField, Submit, TextArea, TextField, Tick } from "@/ui/form";
import { SuburbField, type Suburb } from "@/ui/suburb";
import { TagFields } from "@/ui/tag-fields";
import { WEEK } from "@/ui/words";
import { SpotField } from "./spot-field";

export type Profile = { displayName: string; into: string[]; mat: string; bio: string; addressLine1: string | null; precision: string | null; suburb: string; state: string; postcode: string; dailyPrintHours: number; maxOpenJobs: number; handlingDays: number; cutoffHour: number; workdays: number[]; offersShipping: boolean; offersCollection: boolean; collectionNotes: string; abn: string | null; gstRegistered: boolean };
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: h === 0 ? "Midnight" : h === 12 ? "Midday" : h < 12 ? `${h} am` : `${h - 12} pm` }));

export function ProfileForm({ profile: p, setup, place, tag }: { profile?: Profile; setup?: boolean; place?: Suburb | null; /** What a newcomer wrote on the tag they tried. */ tag?: Pick<Profile, "displayName" | "into" | "mat"> }) {
  const [collect, setCollect] = useState(p?.offersCollection ?? false), [abn, setAbn] = useState(p?.abn ?? "");
  return (
    <Form action={saveProfile} className="grid gap-10">
      {setup && <input type="hidden" name="setup" value="1" />}
      <div className="grid gap-5">
        <TagFields does="Prints" place={p?.suburb ?? place?.suburb} {...(p ? { name: p.displayName, into: p.into, mat: p.mat } : tag && { name: tag.displayName, into: tag.into, mat: tag.mat })} hint="Your first name is plenty. A workshop name is fine too, and it does not have to be a registered business." />
        <TextArea label="A few words about you" name="bio" rows={4} defaultValue={p?.bio} maxLength={1200} hint="What got you into printing, what you like making, and when people can reach you." />
      </div>
      <fieldset className="grid gap-5 border-t-2 border-ink pt-5">
        <legend className="float-left w-full text-xl font-extrabold tracking-tight">Where are you?</legend>
        <p className="clear-both -mt-3 max-w-prose text-sm text-ash">Customers see your suburb and a point on the map that we shift by a few hundred metres. Your street address is only shown to someone who has paid for a job they will collect from you.</p>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Street address" name="addressLine1" defaultValue={p?.addressLine1 ?? ""} autoComplete="address-line1" maxLength={120} />
          <SuburbField label="Suburb" value={p ? { suburb: p.suburb, state: p.state, postcode: p.postcode } : place} />
        </div>
        <SpotField exact={p?.precision === "device"} />
      </fieldset>
      <fieldset className="grid gap-5 border-t-2 border-ink pt-5">
        <legend className="float-left w-full text-xl font-extrabold tracking-tight">How do people get their print?</legend>
        <div className="clear-both grid gap-3">
          <Tick label="I post orders" name="offersShipping" defaultChecked={p?.offersShipping ?? true} hint="You set your own postage prices." />
          <Tick label="People can collect from me" name="offersCollection" checked={collect} onChange={(e) => setCollect(e.target.checked)} hint="Free for the customer, and nothing for you to pack." />
        </div>
        {collect ? <TextArea label="Collection instructions" name="collectionNotes" optional rows={2} maxLength={500} defaultValue={p?.collectionNotes} placeholder="e.g. After 5 pm on weekdays. Knock at the side gate." /> : <input type="hidden" name="collectionNotes" value={p?.collectionNotes ?? ""} />}
      </fieldset>
      <fieldset className="grid gap-5 border-t-2 border-ink pt-5">
        <legend className="float-left w-full text-xl font-extrabold tracking-tight">When do you work?</legend>
        <p className="clear-both -mt-3 max-w-prose text-sm text-ash">The dates we promise customers come from these answers, so please be realistic.</p>
        <Choices legend="Days you pack and post, or hand over" name="workdays" type="checkbox" columns="grid-cols-2 sm:grid-cols-4" defaultValue={(p?.workdays ?? [1, 2, 3, 4, 5]).map(String)} options={WEEK.map(([v, label]) => ({ value: String(v), label }))} />
        <div className="grid items-end gap-5 sm:grid-cols-2">
          <TextField label="Hours a day your printers can run" name="dailyPrintHours" inputMode="decimal" defaultValue={p?.dailyPrintHours ?? 10} hint="Skip hours when noise or fumes matter." />
          <TextField label="Most jobs you want at once" name="maxOpenJobs" inputMode="numeric" defaultValue={p?.maxOpenJobs ?? 4} hint="We stop sending work when you reach this." />
          <TextField label="Working days to finish and pack" name="handlingDays" inputMode="numeric" defaultValue={p?.handlingDays ?? 1} hint="Cooling, cleaning up and boxing." />
          <SelectField label="Last call for today" name="cutoffHour" defaultValue={String(p?.cutoffHour ?? 12)} options={HOURS} hint="Later orders count from your next working day." />
        </div>
      </fieldset>
      <fieldset className="grid gap-5 border-t-2 border-ink pt-5">
        <legend className="float-left w-full text-xl font-extrabold tracking-tight">Business details</legend>
        <TextField className="clear-both max-w-sm" label="ABN" name="abn" optional inputMode="numeric" value={abn} onChange={(e) => setAbn(e.target.value)} hint="Eleven digits. If you earn regularly you will probably need one. Check with the ATO or an accountant." />
        <Tick label="I am registered for GST" name="gstRegistered" defaultChecked={p?.gstRegistered} disabled={!abn.trim()} hint="Your prices already include it. We show customers how much of the total is GST." />
      </fieldset>
      <div><Submit look={setup ? "go" : "plain"} busy="Saving">{setup ? "Save and go on" : "Save changes"}</Submit></div>
    </Form>
  );
}
