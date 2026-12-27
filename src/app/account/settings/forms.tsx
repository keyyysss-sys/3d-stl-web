"use client";

import { changeEmail, changePassword, deleteAccount, saveName } from "@/app/actions/auth";
import { Form, Submit, TextField } from "@/ui/form";

export function NameForm({ name }: { name: string }) {
  return (
    <Form action={saveName}>
      <TextField label="Name" name="name" defaultValue={name} autoComplete="name" maxLength={80} hint="Makers and designers only see your first name." />
      <Submit look="plain" small className="mt-4" busy="Saving">Save name</Submit>
    </Form>
  );
}

export function EmailForm() {
  return (
    <details className="mt-4">
      <summary className="link w-fit cursor-pointer">Use another email</summary>
      <Form action={changeEmail} clearWhenDone className="mt-5 grid gap-4">
        <TextField label="New email" name="email" type="email" inputMode="email" autoComplete="email" hint="We send a link there. Your email changes once you open it and press the button." />
        <TextField label="Your password" name="current" type="password" autoComplete="current-password" />
        <div><Submit look="plain" small busy="Sending">Send the link</Submit></div>
      </Form>
    </details>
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

/** Two steps, because it cannot be taken back. */
export function DeleteForm() {
  return (
    <details>
      <summary className="btn btn-sm btn-plain w-fit cursor-pointer list-none">Delete my account</summary>
      <Form action={deleteAccount} className="mt-5 grid gap-4 border-l-[6px] border-stop bg-desk p-4">
        <p><b>This cannot be undone.</b> Download your information first if you want to keep any of it.</p>
        <TextField label="Your password" name="current" type="password" autoComplete="current-password" />
        <div><Submit look="stop" small busy="Deleting">Yes, delete it for good</Submit></div>
      </Form>
    </details>
  );
}
