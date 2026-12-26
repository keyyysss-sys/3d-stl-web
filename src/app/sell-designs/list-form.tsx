"use client";

import { useState } from "react";
import { listDesign } from "@/app/actions/designing";
import { FilesField } from "@/ui/drop";
import { HobbyField } from "@/ui/tag-fields";
import { Choices, Form, SelectField, Submit, TextArea, TextField, Tick } from "@/ui/form";

type Draft = { title: string; summary: string; creatorName: string; image: string | null };

/** The listing takes shape beside the form, so people can see what a buyer will see. */
export function ListForm({ name, categories, licences }: { name: string; categories: { id: string; name: string }[]; licences: { id: string; name: string; say: string }[] }) {
  const [d, setD] = useState<Draft>({ title: "", summary: "", creatorName: name, image: null });
  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,42rem)_minmax(18rem,26rem)] lg:justify-between">
      <Form action={listDesign} className="grid gap-7" onInput={(e: React.FormEvent<HTMLFormElement>) => { const f = new FormData(e.currentTarget), v = (k: string) => String(f.get(k) ?? ""); setD((x) => ({ ...x, title: v("title"), summary: v("summary"), creatorName: v("creatorName") })); }}>
        <FilesField label="The 3D file" name="modelFileId" purpose="model" one accept=".stl,.3mf,.obj,.step,.stp" hint="STL, 3MF, OBJ or STEP, saved the way up it should print. We slice this exact file to work out prices." />
        <FilesField label="A picture of it" name="imageFileId" purpose="portfolio" one accept="image/*" hint="A photo of a real print sells it best. A render is fine too. Square works well." onChange={(f) => setD((x) => ({ ...x, image: f[0] ? `/api/files/${f[0].id}` : null }))} />
        <TextField label="Name of the design" name="title" maxLength={80} placeholder="e.g. Stackable parts bin" />
        <TextField label="One line about it" name="summary" maxLength={160} hint="What it does and who it is for." placeholder="e.g. Clips to a pegboard and holds up to 2 kg of screws" />
        <TextArea label="Anything a buyer should know" name="description" optional maxLength={4000} rows={5} hint="Sizes it fits, screws it needs, and what material you would choose." />
        <div className="grid items-start gap-7 sm:grid-cols-2">
          <SelectField label="Category" name="categoryId" placeholder="Choose one" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          <TextField label="Name to credit" name="creatorName" maxLength={80} defaultValue={name} hint="Shown on the listing. Your own name or the one you publish under." />
        </div>
        <HobbyField legend="Who is it for?" hint="People find it on the pages of these hobbies. Leave them empty if it is for anybody." />
        <TextField label="Link to it elsewhere" name="sourceUrl" type="url" optional maxLength={300} placeholder="https://" hint="Your page on another design library, if it has one." />
        <Choices legend="What may people do with it?" name="licenceId" defaultValue="authorised" options={licences.map((l) => ({ value: l.id, label: l.name, note: l.say }))} />
        <Tick name="confirmsRights" label="I made this, or the person who did has agreed to it being listed here. It does not copy a brand, a character or someone else’s design." />
        <div><Submit busy="Sending">Send for checking</Submit></div>
      </Form>
      <aside aria-label="Preview of your listing" className="lg:border-l lg:border-line lg:pl-10">
        <div className="lg:sticky lg:top-8">
          <h2 className="mb-4 text-sm font-bold">How it will look</h2>
          <div className="aspect-square overflow-hidden rounded-picture bg-bed">
            {d.image
              // eslint-disable-next-line @next/next/no-img-element -- still private to the person uploading it
              ? <img src={d.image} alt="" className="size-full object-cover" />
              : <span className="grid size-full place-items-center px-8 text-center text-sm text-ash">Your picture goes here</span>}
          </div>
          <p className="mt-3 text-xl leading-tight font-extrabold tracking-tight break-words">{d.title || "Name of the design"}</p>
          <p className="mt-1 break-words text-ash">{d.summary || "One line about it"}</p>
          <p className="mt-2 text-sm">By {d.creatorName || "you"}</p>
          <p className="mt-4 border-t border-line pt-3 text-sm text-ash">The price appears once we have checked the file. It comes from slicing it on real printer profiles, at the rates makers near the buyer charge.</p>
        </div>
      </aside>
    </div>
  );
}
