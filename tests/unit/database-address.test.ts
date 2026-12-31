import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { atSupabase, connectTo } from "@/server/db/address";
import { SUPABASE_ROOTS } from "@/server/db/supabase-roots";

const POOLER = "postgres://postgres.abc:p%40ss@aws-0-ap-southeast-2.pooler.supabase.com:6543/postgres";

it("always encrypts to Supabase and checks who answers, whatever the address says", () => {
  for (const extra of ["", "?sslmode=disable", "?sslmode=no-verify", "?sslmode=require&uselibpqcompat=true", "?ssl=0"]) {
    const c = connectTo(POOLER + extra);
    expect(c.connectionString).toBe(POOLER);
    expect(c.ssl?.ca).toEqual(expect.arrayContaining(SUPABASE_ROOTS));
    expect(c.ssl).not.toHaveProperty("rejectUnauthorized");
  }
  expect(connectTo("postgres://postgres:x@db.abc.supabase.co:5432/postgres").ssl).toBeDefined();
});

it("gives the nightly backup the same certificates", () => {
  const file = readFileSync("db/own/supabase-roots.crt", "utf8").match(/-----BEGIN[^]+?-----END CERTIFICATE-----/g);
  expect(file).toEqual(SUPABASE_ROOTS.map((pem) => pem.trim()));
});

it("leaves every other address, and one with its own certificate, as it is", () => {
  for (const a of ["postgres://fettle:x@db:5432/fettle", "postgres://x@evil-supabase.co/x", "postgres://x@supabase.com.evil.test/x?sslmode=require", `${POOLER}?sslrootcert=/run/ca.crt`, "host=/var/run/postgresql"]) expect(connectTo(a)).toEqual({ connectionString: a });
  expect(atSupabase("https://abc.storage.supabase.co/storage/v1/s3")).toBe(true);
  expect(atSupabase(undefined)).toBe(false);
});

it("carries root certificates that are what they say and still good for a while", () => {
  for (const pem of SUPABASE_ROOTS) {
    const c = new X509Certificate(pem);
    expect(c.ca && c.subject.includes("Supabase Root 2021 CA") && c.verify(c.publicKey)).toBe(true);
  }
  // Fails a year before the last one runs out, so that somebody fetches the next.
  expect(Math.max(...SUPABASE_ROOTS.map((p) => Date.parse(new X509Certificate(p).validTo)))).toBeGreaterThan(Date.now() + 365 * 86_400_000);
});
