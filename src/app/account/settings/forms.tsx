"use client";

import { changePassword, saveName } from "@/app/actions/auth";
import { Form, Submit, TextField } from "@/ui/form";

export function NameForm({ name }: { name: string }) {
  return (
    <Form action={saveName}>
      <TextField label="Name" name="name" defaultValue={name} autoComplete="name" maxLength={80} hint="Makers and designers only see your first name." />
      <Submit look="plain" small className="mt-4" busy="Saving">Save name</Submit>
    </Form>
  );
}

export function PasswordForm() {
  return (
    <Form action={changePassword} clearWhenDone className="grid gap-4">
      <TextField label="Current password" name="current" type="password" autoComplete="current-password" />
      <TextField label="New password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters. Three or four words work well." />
      <div><Submit look="plain" small busy="Changing">Change password</Submit></div>
    </Form>
  );
}
