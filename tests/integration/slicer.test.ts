import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { env, resetEnvForTests } from "@/server/env";
import { createQuote, getQuote } from "@/server/quotes/service";
import { openShop, part } from "./shop";
import { drain, maker, place, upload, visitor } from "./world";

openShop();
const real = env().ORCA_BIN;

/** Stands in front of the real slicer and dies the way it does, for jobs whose settings match. */
function crashesOn(pattern: string) {
  const bin = join(mkdtempSync(join(tmpdir(), "slicer-")), "orca");
  writeFileSync(bin, `#!/bin/sh\nfor a in "$@"; do case "$a" in *process.json) p="\${a#*;}";; esac; done\nif grep -q '${pattern}' "$p"; then kill -SEGV $$; fi\nexec ${real} "$@"\n`);
  chmodSync(bin, 0o755);
  process.env.ORCA_BIN = bin;
  resetEnvForTests();
}
afterEach(() => {
  delete process.env.ORCA_BIN;
  resetEnvForTests();
});

async function quoteFor(filename: string) {
  await maker("Coburg Prints", "coburg vic");
  const v = visitor(), f = await upload(v, part, filename);
  return { v, id: await createQuote(v, { fileId: f.id }, await place("brunswick vic")) };
}

describe("when the slicer crashes", () => {
  it("tries its other way of building supports, and records which one the price came from", async () => {
    crashesOn('"support_type":"tree(auto)"');
    const { v, id } = await quoteFor("bracket.stl");
    await drain();
    const q = await getQuote(v, id);
    expect(q).toMatchObject({ status: "priced", basis: "sliced" });
    const [s] = await db.select().from(schema.slices).where(eq(schema.slices.id, q.sliceId!));
    expect(s.settings).toMatchObject({ support_type: "normal(auto)", enable_support: "1" });
    expect(s.printSeconds).toBeGreaterThan(0);
  });

  it("asks a maker for a price instead of leaving the customer waiting when nothing works", async () => {
    crashesOn(".");
    const { v, id } = await quoteFor("bracket.stl");
    await drain({ hurry: ["slice.run"], expectFailures: true });
    const [s] = await db.select().from(schema.slices);
    expect(s.status).toBe("failed");
    expect(s.error).toContain("SIGSEGV");
    expect((await getQuote(v, id)).status).toBe("needs_manual");
  });
});
