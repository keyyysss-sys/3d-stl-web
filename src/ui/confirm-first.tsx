import { emailLive } from "@/server/email/outbox";
import { ResendButton } from "./resend-button";

/** Shown wherever an unconfirmed email address is in the way. Never claims an email went out when none can. */
export function ConfirmFirst({ email }: { email: string }) {
  return emailLive()
    ? <>Every job goes to {email}, so we need to know it reaches you. Open the link we sent there, then come back to this page.<ResendButton /></>
    : <>Every job goes to {email}, so we need to know it reaches you. This test site does not send email. Someone with staff access can open the confirmation link for you.</>;
}
