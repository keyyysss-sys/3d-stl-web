"use client";

import { saveProfile } from "@/app/actions/designing";
import { Choices, Form, MoneyField, Submit, TextArea, TextField } from "@/ui/form";
import { SuburbField, type Suburb } from "@/ui/suburb";
import { AVAILABLE } from "@/ui/words";

export type Studio = { displayName: string; company: string | null; headline: string; bio: string; yearsExperience: number; software: string[]; hourlyRateCents: number | null; minimumProjectCents: number; availability: keyof typeof AVAILABLE; suburb: string; state: string; postcode: string; links: { label: string; url: string }[]; specialisationIds: string[] };

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <fieldset className="grid gap-5 border-t-2 border-ink pt-5"><legend className="float-left w-full text-xl font-extrabold tracking-tight">{title}</legend><div className="clear-both grid gap-5">{children}</div></fieldset>;

export function StudioForm({ studio: s, kinds, setup, place }: { studio?: Studio; kinds: { id: string; name: string; blurb: string }[]; setup?: boolean; place?: Suburb | null }) {
  return (
    <Form action={saveProfile} className="grid gap-10">
      {setup && <input type="hidden" name="setup" value="1" />}
      <div className="grid gap-5">
        <TextField label="Name customers will see" name="displayName" defaultValue={s?.displayName} maxLength={60} hint="Your own name or your studio’s." />
        <TextField label="What you do, in one line" name="headline" defaultValue={s?.headline} maxLength={100} hint="It sits under your name everywhere. Say what you are good at, not that you are passionate about it." placeholder="e.g. Small plastic parts that have to fit first time" />
        <SuburbField className="max-w-md" label="Suburb" hint="Customers see this, not your address." value={s ? { suburb: s.suburb, state: s.state, postcode: s.postcode } : place} />
      </div>
      <Group title="What work do you want?">
        <Choices legend="Kinds of work" name="specialisationIds" type="checkbox" columns="sm:grid-cols-2" defaultValue={s?.specialisationIds} options={kinds.map((k) => ({ value: k.id, label: k.name, note: k.blurb }))} />
        <Choices legend="When could you start?" name="availability" columns="sm:grid-cols-3" defaultValue={s?.availability ?? "now"} options={Object.entries(AVAILABLE).map(([value, label]) => ({ value, label }))} />
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <MoneyField label="Smallest project you take" name="minimumProjectCents" cents={s?.minimumProjectCents} hint="Customers see “projects from” this." />
          <MoneyField label="Hourly rate" name="hourlyRateCents" optional cents={s?.hourlyRateCents} hint="Shown on your page if you give one." />
        </div>
      </Group>
      <Group title="Why should they pick you?">
        <TextArea label="About you" name="bio" optional rows={6} maxLength={2000} defaultValue={s?.bio} hint="Training, jobs you are proud of, how you like to work." />
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <TextField label="Years of experience" name="yearsExperience" inputMode="numeric" defaultValue={s?.yearsExperience ?? 0} maxLength={2} />
          <TextField label="Company" name="company" optional defaultValue={s?.company ?? ""} maxLength={80} autoComplete="organization" />
        </div>
        <TextField label="Software you use" name="software" optional defaultValue={s?.software.join(", ")} maxLength={200} hint="Separate with commas." placeholder="e.g. SolidWorks, Fusion, Blender" />
      </Group>
      <Group title="Where else is your work?">
        <p className="-mt-2 max-w-prose text-sm text-ash">Your own site, or a profile on any other one. Customers see these as links. We do not copy anything from them.</p>
        {[1, 2, 3].map((n) => <TextField key={n} label={`Link ${n}`} name={`link${n}`} optional type="url" inputMode="url" defaultValue={s?.links[n - 1]?.url} maxLength={300} placeholder="https://" />)}
      </Group>
      <div><Submit look={setup ? "go" : "plain"} busy="Saving">{setup ? "Save and go on" : "Save changes"}</Submit></div>
    </Form>
  );
}
