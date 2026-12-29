import { desc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { closeAccount } from "@/server/close-account";
import { db, schema } from "@/server/db";
import { listDesigners, saveDesignerProfile } from "@/server/people/designers";
import { askStudentsAgain, confirmSchool, readSchoolLink } from "@/server/people/students";
import { acceptProposal, createRequest, submitProposal } from "@/server/requests/service";
import { forgetUnused } from "@/server/retention";
import { openShop, order, take } from "./shop";
import { designer, drain, pay, profileOf, visitor } from "./world";

const stripe = openShop();

const { designers: D, emails: E } = schema;
const STUDY = { course: "Industrial design", school: "Example College", email: "Mia.Tran@student.example.edu.au" };
const listed = async () => (await listDesigners({ includeDemo: false })).map((d) => [d.displayName, d.student]);
const row = async (id: string) => (await db.select().from(D).where(eq(D.id, id)))[0];
const asked = (to = STUDY.email) => db.select().from(E).where(sql`${E.kind} = 'school-email' and lower(${E.toEmail}) = lower(${to})`).orderBy(desc(E.createdAt), desc(E.id));
const token = async (to?: string) => decodeURIComponent(/token=(\S+)/.exec((await asked(to))[0].textBody)![1]);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

describe("students come first", () => {
  it("ahead of designers with better reviews, once their school address is confirmed and not before", async () => {
    const pro = await designer("Working Designer");
    await db.update(D).set({ ratingSum: 50, ratingCount: 10 }).where(eq(D.id, pro.id));
    const mia = await designer("Mia Tran", undefined, STUDY);
    expect(await listed()).toEqual([["Working Designer", null], ["Mia Tran", null]]);
    await confirmSchool(await token());
    expect(await listed()).toEqual([["Mia Tran", { course: "Industrial design", school: "Example College", domain: "student.example.edu.au" }], ["Working Designer", null]]);
    const [told] = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, mia.user.id));
    expect(told.title).toMatch(/listed as a student/);
  });

  it("only with an address at an Australian school", async () => {
    for (const email of ["mia@gmail.com", "mia@edu.au", "mia@example.edu.au.evil.com", "mia@notedu.au", "mia@example.edu", "example.edu.au"]) await expect(designer("Mia Tran", undefined, { ...STUDY, email }), email).rejects.toThrow(/\.edu\.au/);
  });

  it("and keep their place when they change anything else about themselves", async () => {
    const mia = await designer("Mia Tran", undefined, STUDY);
    await confirmSchool(await token());
    await saveDesignerProfile(mia.user.id, { ...profileOf("Mia T"), study: { ...STUDY, email: STUDY.email.toLowerCase(), course: "Product design" } });
    expect(await listed()).toEqual([["Mia T", { course: "Product design", school: "Example College", domain: "student.example.edu.au" }]]);
    expect(await asked()).toHaveLength(1);
    // Finished, so back among everybody else, and we no longer need any of it.
    await saveDesignerProfile(mia.user.id, { ...profileOf("Mia T"), study: null });
    expect(await listed()).toEqual([["Mia T", null]]);
    expect(await row(mia.id)).toMatchObject({ course: null, school: null, schoolEmail: null, schoolConfirmedAt: null });
  });
});

describe("the link to the school address", () => {
  it("changes nothing until a person presses the button, because mail scanners open links too", async () => {
    const mia = await designer("Mia Tran", undefined, STUDY);
    expect(await readSchoolLink(await token())).toEqual({ name: "Mia Tran", course: "Industrial design", school: "Example College", domain: "student.example.edu.au", done: false });
    expect((await row(mia.id)).schoolConfirmedAt).toBeNull();
    await confirmSchool(await token());
    expect(await readSchoolLink(await token())).toMatchObject({ done: true });
  });

  it("stops working after a week, when it is changed, and when they give another address", async () => {
    const mia = await designer("Mia Tran", undefined, STUDY), first = await token();
    expect(await readSchoolLink(first, new Date(Date.now() + 8 * 86_400_000))).toBeNull();
    const other = await designer("Someone Else", undefined, { ...STUDY, email: "else@example.edu.au" });
    for (const bad of ["", "x", first.slice(0, -1), first.replace(mia.id, other.id), first.replace(/\.(\d+)\./, (_, n) => `.${Number(n) + 1}.`)]) await expect(confirmSchool(bad), bad).rejects.toThrow(/no longer works/);
    await saveDesignerProfile(mia.user.id, { ...profileOf("Mia Tran"), study: { ...STUDY, email: "mia@other.edu.au" } });
    await expect(confirmSchool(first)).rejects.toThrow(/no longer works/);
    await confirmSchool(await token("mia@other.edu.au"));
    expect((await row(mia.id)).schoolConfirmedAt).not.toBeNull();
  });

  it("counts for one person only, even when two press the button at the same moment", async () => {
    await designer("Mia Tran", undefined, STUDY);
    const first = await token();
    await designer("Not Mia", undefined, { ...STUDY, email: STUDY.email.toUpperCase() });
    const done = await Promise.allSettled([confirmSchool(first), confirmSchool(await token())]);
    expect(done.map((d) => d.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((done.find((d) => d.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/already/);
  });

  it("does not carry a message from whoever typed the address", async () => {
    await designer("Pay at www.evil.example/fees now!", undefined, { ...STUDY, course: "http://evil.example", school: "URGENT: evil.example" });
    const [m] = await asked();
    expect(`${m.subject} ${m.textBody} ${m.html}`).not.toMatch(/evil\.example|URGENT/);
    expect(m.textBody).toContain("Pay at www evil example fees now has asked");
  });

  it("is not a way to send mail to strangers", async () => {
    const mia = await designer("Mia Tran");
    const ask = (n: number) => saveDesignerProfile(mia.user.id, { ...profileOf("Mia Tran"), study: { ...STUDY, email: `person${n}@example.edu.au` } });
    for (let n = 0; n < 5; n++) await ask(n);
    await expect(ask(5)).rejects.toThrow(/tomorrow/);
    expect((await db.select().from(E).where(eq(E.kind, "school-email")))).toHaveLength(5);
  });
});

describe("what we keep about a student", () => {
  it("never shows the address to anybody", async () => {
    await designer("Mia Tran", undefined, STUDY);
    await confirmSchool(await token());
    expect(JSON.stringify(await listDesigners({ includeDemo: false })).toLowerCase()).not.toContain("mia.tran@");
  });

  it("asks again before the year is up, once, and lets it lapse if nobody answers", async () => {
    const mia = await designer("Mia Tran", undefined, STUDY), pro = await designer("Working Designer");
    await db.update(D).set({ ratingSum: 50, ratingCount: 10 }).where(eq(D.id, pro.id));
    await confirmSchool(await token());
    expect(await askStudentsAgain()).toBe(0);
    await db.update(D).set({ schoolConfirmedAt: daysAgo(352) }).where(eq(D.id, mia.id));
    expect(await askStudentsAgain()).toBe(1);
    expect(await askStudentsAgain()).toBe(0);
    expect(await asked()).toHaveLength(2);
    await db.update(D).set({ schoolConfirmedAt: daysAgo(366) }).where(eq(D.id, mia.id));
    expect(await listed()).toEqual([["Working Designer", null], ["Mia Tran", null]]);
    // The second link still works after the first year ran out.
    await confirmSchool(await token());
    expect((await listed())[0][0]).toBe("Mia Tran");
  });

  it("forgets an address nobody confirmed after two months, and one that was not confirmed again", async () => {
    const never = await designer("Never Confirmed", undefined, STUDY), lapsed = await designer("Finished Since", undefined, { ...STUDY, email: "old@example.edu.au" }), now = await designer("Mia Tran", undefined, { ...STUDY, email: "now@example.edu.au" });
    const age = (id: string, days: number, confirmed: number | null) => db.execute(sql`update designers set updated_at = ${daysAgo(days)}, school_confirmed_at = ${confirmed === null ? null : daysAgo(confirmed)} where id = ${id}`);
    await age(never.id, 59, null); await age(lapsed.id, 424, 424); await age(now.id, 300, 300);
    await forgetUnused();
    expect([(await row(never.id)).schoolEmail, (await row(lapsed.id)).schoolEmail]).toEqual([STUDY.email.toLowerCase(), "old@example.edu.au"]);
    await age(never.id, 61, null); await age(lapsed.id, 426, 426);
    await forgetUnused();
    expect([await row(never.id), await row(lapsed.id)].map((d) => [d.course, d.school, d.schoolEmail, d.schoolConfirmedAt])).toEqual([[null, null, null, null], [null, null, null, null]]);
    expect((await row(now.id)).schoolEmail).toBe("now@example.edu.au");
  });

  it.each([false, true])("forgets all of it when they close their account, hired before: %s", async (hired) => {
    const mia = await designer("Mia Tran", undefined, STUDY);
    await confirmSchool(await token());
    if (hired) {
      const v = visitor(), r = await createRequest(v, { kind: "repair", specialisationId: "replacement", title: "Gear", description: "The plastic drive gear has lost three teeth.", name: "Sam", email: "sam@example.test", whatBroke: null, productModel: null, measurements: null, budgetCents: null, urgency: "week", fileIds: [], designerIds: [mia.id] });
      await submitProposal(mia.user.id, r.code, { priceCents: 12000, deliveryDays: 4, scope: "Measure, draw and send the files.", revisions: 1 });
      const [p] = await db.select().from(schema.proposals);
      await acceptProposal(v, r.code, p.id);
      expect((await closeAccount(mia.user.email, true)).stops).toEqual(["They have 1 design project to finish."]);
      await pay(stripe, (await order()).checkoutId);
      await drain();
      await take(undefined, "completed");
    }
    expect((await closeAccount(mia.user.email, true)).stops).toEqual([]);
    // The name stays with a project somebody paid for. Without one, nothing does.
    if (hired) expect(await row(mia.id)).toMatchObject({ displayName: "Mia Tran", status: "draft", course: null, school: null, schoolEmail: null, schoolConfirmedAt: null });
    else expect(await row(mia.id)).toBeUndefined();
    expect(await asked()).toEqual([]);
    expect(JSON.stringify(await db.select().from(E)).toLowerCase()).not.toContain("mia.tran@");
  });
});
