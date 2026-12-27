import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { BRAND, POLICY } from "../../config";
import { db, schema, type Conn } from "../db";
import { notify, sendEmail } from "../email/outbox";
import { env } from "../env";
import { Refused } from "../errors";

/**
 * Students are listed before other designers. What makes somebody one is a mailbox at an Australian school, because only
 * education and training providers may hold a name that ends in .edu.au. It proves that they can read that mailbox and
 * nothing more, so pages say "school email confirmed" and never "verified student". It is asked for again every year.
 *
 * We never ask for a student card, and the address itself is shown to nobody but them and our staff.
 */
const D = schema.designers;
type Designer = typeof D.$inferSelect;
export type Study = { course: string; school: string; email: string };
/** What anybody may know: the course, the school, and whose address was confirmed. */
export type Student = { course: string; school: string; domain: string };

const DAY = 86_400_000;
/** What a school address looks like, and what to say when it does not. */
export const AT_SCHOOL = /^[^\s@]+@(?:[a-z0-9-]+\.)+edu\.au$/;
export const NOT_A_SCHOOL = "Use the email your school gave you. It has to end in .edu.au, because only Australian schools, TAFEs and universities can have one of those.";
const domainOf = (email: string) => email.split("@")[1];

/** In a query: their school address was confirmed within the last year. */
export const STUDYING = sql<boolean>`(${D.schoolConfirmedAt} is not null and ${D.schoolConfirmedAt} > now() - make_interval(days => ${POLICY.studentDays}))`;
/** In a query: the public part, or null. The address stays in the database. */
export const STUDENT = sql<Student | null>`case when ${STUDYING} then jsonb_build_object('course', ${D.course}, 'school', ${D.school}, 'domain', split_part(${D.schoolEmail}, '@', 2)) end`;
export const studentOf = (d: Pick<Designer, "course" | "school" | "schoolEmail" | "schoolConfirmedAt">, now = Date.now()): Student | null =>
  d.course && d.school && d.schoolEmail && d.schoolConfirmedAt && +d.schoolConfirmedAt > now - POLICY.studentDays * DAY ? { course: d.course, school: d.school, domain: domainOf(d.schoolEmail) } : null;

/** The columns to save for somebody who says they are studying, or not. A new address has to be confirmed again. */
export function studyColumns(before: Designer | undefined, study: Study | null) {
  if (!study) return { course: null, school: null, schoolEmail: null, schoolConfirmedAt: null };
  const schoolEmail = study.email.trim().toLowerCase();
  if (!AT_SCHOOL.test(schoolEmail)) throw new Refused(NOT_A_SCHOOL);
  return { course: study.course.trim(), school: study.school.trim(), schoolEmail, schoolConfirmedAt: before?.schoolEmail === schoolEmail ? before.schoolConfirmedAt : null };
}

const sign = (id: string, email: string, until: number) => createHmac("sha256", env().AUTH_SECRET).update(`school:${id}:${email}:${until}`).digest("base64url").slice(0, 32);
const tokenFor = (d: Designer, days: number) => {
  const until = Math.floor(Date.now() / 1000) + days * 86_400;
  return `${d.id}.${until}.${sign(d.id, d.schoolEmail!, until)}`;
};

/** A name with nothing in it that a mail program could turn into a link. */
const plainly = (name: string) => name.replace(/[^\p{L}\p{N}'’ -]+/gu, " ").replace(/\s+/g, " ").trim() || "Somebody";

/**
 * Writes to the school address with a link that proves they can read it. Whoever typed the address may not own it, so
 * the message quotes nothing they wrote except a cleaned-up name. Returns false if this reminder has gone out before.
 */
export async function sendSchoolLink(conn: Conn, d: Designer, o: { again?: string } = {}): Promise<boolean> {
  const token = tokenFor(d, o.again ? 30 : 7), who = plainly(d.displayName);
  return sendEmail(conn, {
    kind: "school-email", to: d.schoolEmail!, dedupeKey: `school-email:${d.id}:${o.again ?? token}`, subject: o.again ? "Are you still studying?" : "Confirm that you are a student",
    body: [
      o.again
        ? `${who} is listed as a student on ${BRAND.name}. We check once a year. If you are still studying, confirm it and nothing changes. If you have finished, do nothing and your page carries on without it.`
        : `${who} has asked to be listed as a student on ${BRAND.name}, where people hire hobbyists and students to draw things for them. If that is you, confirm that you can read this address.`,
      `Customers see your course, your school and ${domainOf(d.schoolEmail!)}. They never see this address.`,
      "If this is not you, ignore it. Nothing happens unless somebody presses the button on the page.",
    ],
    action: { label: "Confirm where I study", url: `${env().APP_URL}/verify/school?token=${encodeURIComponent(token)}` },
  });
}

/** Who a link belongs to, if it is genuine, in time and still about the address they gave. */
async function open(conn: Conn, token: string, now: Date, lock = false): Promise<Designer | null> {
  const [, id, until, mac] = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(\d{10})\.([\w-]{32})$/.exec(token) ?? [];
  if (!id || Number(until) * 1000 < now.getTime()) return null;
  const find = conn.select().from(D).where(eq(D.id, id));
  const [d] = lock ? await find.for("update") : await find;
  if (!d?.schoolEmail) return null;
  const a = Buffer.from(sign(d.id, d.schoolEmail, Number(until))), b = Buffer.from(mac);
  return a.length === b.length && timingSafeEqual(a, b) ? d : null;
}

/** For the page behind the link. Changes nothing, because mail scanners open links as well. */
export async function readSchoolLink(token: string, now = new Date()): Promise<(Student & { name: string; done: boolean }) | null> {
  const d = await open(db, token, now);
  return d && { name: d.displayName, course: d.course!, school: d.school!, domain: domainOf(d.schoolEmail!), done: !!d.schoolConfirmedAt && +d.schoolConfirmedAt > now.getTime() - (POLICY.studentDays - ASK_AGAIN) * DAY };
}

export async function confirmSchool(token: string): Promise<void> {
  await db.transaction(async (tx) => {
    const d = await open(tx, token, new Date(), true);
    if (!d) throw new Refused("This link no longer works. Ask for a new one from your profile.", 410);
    // Two people pressing at the same moment take turns, so the second hears why.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`school:${d.schoolEmail}`}))`);
    const [taken] = await tx.select({ id: D.id }).from(D).where(and(eq(D.schoolEmail, d.schoolEmail!), isNotNull(D.schoolConfirmedAt), ne(D.id, d.id)));
    if (taken) throw new Refused("Another profile already uses this school address. Write to us if that is not you.", 409);
    await tx.update(D).set({ schoolConfirmedAt: new Date() }).where(eq(D.id, d.id));
    if (!studentOf(d)) await notify(tx, d.userId, { title: "You are listed as a student", body: "Students come first in the list of designers.", href: d.status === "active" ? `/designers/${d.slug}` : "/offer-design/start" });
  });
}

/** How many days before the year is up we ask again. */
const ASK_AGAIN = 14;
/** Runs every hour. Each confirmation gets one reminder, however often this runs. Says how many it sent. */
export async function askStudentsAgain(now = new Date()): Promise<number> {
  const due = await db.select().from(D).where(and(eq(D.status, "active"), isNotNull(D.schoolEmail), sql`${D.schoolConfirmedAt} between ${new Date(now.getTime() - POLICY.studentDays * DAY)} and ${new Date(now.getTime() - (POLICY.studentDays - ASK_AGAIN) * DAY)}`,
    // Whoever has had theirs would otherwise be found again every hour, and with enough of them nobody else's turn would come.
    sql`not exists (select 1 from emails e where e.dedupe_key = 'school-email:' || ${D.id} || ':' || to_char(${D.schoolConfirmedAt} at time zone 'UTC', 'YYYY-MM-DD'))`)).limit(200);
  let sent = 0;
  for (const d of due) if (await sendSchoolLink(db, d, { again: d.schoolConfirmedAt!.toISOString().slice(0, 10) })) sent++;
  return sent;
}
