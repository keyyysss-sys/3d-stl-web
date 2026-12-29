"use client";

import { useRef } from "react";
import { choosePlace } from "@/app/actions/shop";
import { Form, FormMessage, Submit } from "./form";
import { SuburbField, type Suburb } from "./suburb";

/** Tells us where someone is, once. Choosing from the list is enough; there is no second button to find. */
export function PlaceForm({ place, label }: { place: Suburb | null; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <Form action={choosePlace} quiet>
      <div ref={box} className="flex items-start gap-2">
        <SuburbField key={place?.postcode ?? "none"} className="flex-1" label={label} locate={!place} onPick={() => setTimeout(() => box.current?.closest("form")?.requestSubmit(), 0)} />
        <Submit look="plain" className="mt-[1.65rem]" busy="Looking">{place ? "Change" : "Show me"}</Submit>
      </div>
      <FormMessage className="mt-2" />
    </Form>
  );
}
