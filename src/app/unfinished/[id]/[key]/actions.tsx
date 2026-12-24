"use client";

import { carryOn, stopReminders } from "@/app/actions/orders";
import { Form, Submit } from "@/ui/form";

type Props = { id: string; link: string };
const Ids = ({ id, link }: Props) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="key" value={link} /></>;

export const CarryOn = (p: Props) => <Form action={carryOn} className="mt-7"><Ids {...p} /><Submit busy="Getting your prints">Carry on ordering</Submit></Form>;
export const StopReminders = ({ look, ...p }: Props & { look: "go" | "quiet" }) => <Form action={stopReminders}><Ids {...p} /><Submit look={look} busy="Stopping">Stop reminders</Submit></Form>;
