import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { describeError } from "../lib/describe-error";
import { HOBBY_IDS, MOST_HOBBIES } from "../lib/hobbies";
import { noNul, withoutHidden } from "../lib/typed";
import { Refused } from "./errors";
import { NotAllowed } from "./orders/state";
import { wrongName } from "./people/names";

/** What a form gets back. `at` changes on every success, so the same message can be shown twice. */
export type State = { error?: string; fields?: Record<string, string>; done?: string; at?: number };

/**
 * Anybody can join with an address that is not theirs. Everything about a job goes to that address, and its owner can take the
 * account over by choosing a new password. So nobody works here, or says which bank account is paid, before they have shown that they can read it.
 */
export function mustBeConfirmed(user: { emailVerified: boolean } | null): void {
  if (!user?.emailVerified) throw new Refused("Confirm your email address first. Open the link we emailed you, then come back and press this again.");
}

/** Runs one change for a form. Problems we can explain are shown; anything else is logged and kept vague. */
export async function attempt(fn: () => Promise<string | void>): Promise<State> {
  try {
    return { done: (await fn()) ?? "", at: Date.now() };
  } catch (e) {
    unstable_rethrow(e);
    return explain(e);
  }
}

export function explain(e: unknown): State {
  if (e instanceof Refused) return { error: e.message };
  if (e instanceof NotAllowed) return { error: "This has moved on since you opened the page. Reload to see where it is up to." };
  if (e instanceof z.ZodError) {
    const fields: Record<string, string> = {};
    for (const i of e.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
    return { error: Object.keys(fields).length > 1 ? "Some answers need another look." : Object.values(fields)[0], fields };
  }
  console.error(JSON.stringify({ level: "error", msg: "action failed", error: describeError(e, true) }));
  return { error: "Something went wrong on our side and nothing was changed. Please try again." };
}

const tidy = (v: unknown) => (typeof v === "string" ? noNul(v) : v);
/** Reads a form with a zod shape. A field declared as an array collects every value with that name. */
export function read<T extends z.ZodRawShape>(form: FormData, shape: T): z.infer<z.ZodObject<T>> {
  const raw: Record<string, unknown> = {};
  for (const [k, type] of Object.entries(shape)) raw[k] = type instanceof z.ZodArray ? form.getAll(k).map(tidy).filter((v) => v !== "") : (tidy(form.get(k)) ?? undefined);
  return z.object(shape).parse(raw);
}

const seen = (v: unknown) => (typeof v === "string" ? withoutHidden(v) : v);
const named = (v: string | null | undefined, ctx: z.RefinementCtx) => { const wrong = v && wrongName(v); if (wrong) ctx.addIssue({ code: "custom", message: wrong }); };

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Field types with messages that say what to do. */
export const f = {
  text: (what: string, max = 200, min = 1) => z.preprocess((v) => seen(v) ?? "", z.string().trim().min(min, min > 1 ? `Enter ${what}, at least ${min} characters.` : `Enter ${what}.`).max(max, `Keep ${what} under ${max} characters.`)),
  maybe: (max = 200) => z.preprocess((v) => blank(seen(v)), z.string().trim().max(max, `Keep this under ${max} characters.`).optional()).transform((v) => v ?? null),
  /** What a person or a business wants to be called. */
  name: (what: string, max = 80, min = 1) => f.text(what, max, min).superRefine(named),
  maybeName: (max = 80) => f.maybe(max).superRefine(named),
  /** A password somebody has already. Every character counts, so nothing is taken off it. */
  secret: (what = "your password") => z.preprocess((v) => v ?? "", z.string().min(1, `Enter ${what}.`).max(128)),
  email: () => z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : ""), z.email("Enter an email address like name@example.com.").max(254)),
  /** Typed in dollars, stored in cents. */
  dollars: (what: string, min = 0, max = 100_000) => z.preprocess((v) => (typeof v === "string" ? v.replace(/[$,\s]/g, "") : v), z.string({ error: `Enter ${what}.` }).regex(/^\d{1,6}(\.\d{1,2})?$/, `Enter ${what} in dollars, like 12.50.`)).transform((v) => Math.round(Number(v) * 100)).refine((c) => c >= min * 100 && c <= max * 100, `${what[0].toUpperCase()}${what.slice(1)} should be between $${min} and $${max.toLocaleString("en-AU")}.`),
  maybeDollars: (what: string, max = 100_000) => z.preprocess((v) => (typeof v === "string" ? v.replace(/[$,\s]/g, "") || undefined : v), z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, `Enter ${what} in dollars, or leave it empty.`).optional()).transform((v) => (v ? Math.round(Number(v) * 100) || null : null)).refine((c) => c === null || c <= max * 100, "That amount is too large."),
  whole: (what: string, min: number, max: number) => z.preprocess(blank, z.coerce.number({ error: `Enter ${what}.` }).int("Use a whole number.").min(min, `This cannot be less than ${min}.`).max(max, `This cannot be more than ${max}.`)),
  /** A choice from a list whose values we look up later. */
  choice: (what: string) => z.preprocess((v) => v ?? "", z.string().trim().min(1, `Choose ${what}.`).max(40)),
  agreed: (message: string) => z.preprocess((v) => v === "on" || v === "true" || v === "1", z.literal(true, { error: message })),
  tick: () => z.preprocess((v) => v === "on" || v === "true" || v === "1", z.boolean()),
  pick: <const T extends readonly [string, ...string[]]>(values: T, message = "Choose one.") => z.enum(values, { error: message }),
  id: (message = "Choose one from the list.") => z.uuid(message),
  maybeId: () => z.preprocess(blank, z.uuid().optional()).transform((v) => v ?? null),
  ids: () => z.array(z.uuid()).max(30),
  list: (max = 30) => z.array(z.string().max(80)).max(max),
  json: <T extends z.ZodType>(type: T) => z.preprocess((v) => { try { return JSON.parse(String(v), (_, x) => tidy(x)); } catch { return undefined; } }, type),
} as const;

/** Which hobbies somebody ticked. Anything we do not list is refused, so it can always be shown. */
export const hobbiesIn = () => z.array(z.enum(HOBBY_IDS, { error: "Choose from the list." })).max(MOST_HOBBIES, `Choose up to ${MOST_HOBBIES}.`);

export const STATES = ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT"] as const;
