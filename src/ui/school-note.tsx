import { emailLive } from "@/server/email/outbox";
import { Notice } from "./bits";
import { ResendSchool } from "./resend-school";

/** Shown to a student whose school address has not been confirmed yet, or not in the last year. */
export function SchoolNote({ study, className }: { study: { email: string; confirmed: boolean } | null; className?: string }) {
  if (!study || study.confirmed) return null;
  return (
    <Notice className={className} title="One more step to be listed as a student">
      <p>{emailLive() ? <>Open the link we sent to {study.email}. It lasts a week.</> : <>The link goes to {study.email}, but this test site does not send email. Someone with staff access can open it for you.</>} Until then your page works like everybody else’s.</p>
      <ResendSchool />
    </Notice>
  );
}
