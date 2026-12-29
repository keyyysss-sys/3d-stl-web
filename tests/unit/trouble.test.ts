import { afterEach, expect, it, vi } from "vitest";
import { explain } from "@/server/action";
import { Refused } from "@/server/errors";
import { endpoint } from "@/server/http";

afterEach(() => { vi.restoreAllMocks(); });

it("gives each failure of ours a code, the same for the person and in the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {}), broken = new Error("The database went away");
  const line = (n: number) => JSON.parse(log.mock.calls[n][0] as string) as Record<string, string>;
  const form = explain(broken).error!, answer = await endpoint(new Request("https://fettle.test/api/quotes/1?key=secret"), async () => { throw broken; });
  const { error } = (await answer.json()) as { error: string };
  expect(answer.status).toBe(500);
  expect(line(0)).toMatchObject({ msg: "action failed", code: expect.stringMatching(/^E-[0-9A-Z]{6}$/), error: expect.stringContaining("The database went away") });
  expect(line(1)).toMatchObject({ msg: "endpoint failed", path: "/api/quotes/1" });
  expect(form).toContain(`please mention ${line(0).code}.`);
  expect(error).toContain(`please mention ${line(1).code}.`);
  expect(line(0).code).not.toBe(line(1).code);
  // What went wrong stays with us.
  expect(form + error).not.toContain("database");
});

it("keeps quiet about what is no fault of ours", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(explain(new Refused("That price has run out."))).toEqual({ error: "That price has run out." });
  expect(log).not.toHaveBeenCalled();
});
