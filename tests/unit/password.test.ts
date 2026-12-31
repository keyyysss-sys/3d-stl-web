import { hashPassword as scrypt } from "better-auth/crypto";
import { afterEach, expect, it, vi } from "vitest";
import { BRAND } from "@/config";
import { easyToGuess, hash, verify } from "@/server/auth/password";

afterEach(() => { vi.restoreAllMocks(); });

it("stores Argon2id, and never the same thing twice", async () => {
  const [a, b] = [await hash("correct horse battery"), await hash("correct horse battery")];
  for (const h of [a, b]) expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[\w+/]{22}\$[\w+/]{43}$/);
  expect(a).not.toBe(b);
});

it.each([["Argon2id", hash], ["the older scrypt", scrypt]])("tells right from wrong with %s", async (_, make) => {
  const long = "x".repeat(127);
  for (const [password, wrong] of [
    ["correct horse battery", "Correct horse battery"], ["", " "], [" with spaces ", "with spaces"],
    [`${long}a`, `${long}b`], ["🦘".repeat(64), "🦘".repeat(63)], ["one\0two three", "one\0two four"],
  ]) {
    const stored = await make(password);
    expect(await verify({ hash: stored, password }), password).toBe(true);
    expect(await verify({ hash: stored, password: wrong }), wrong).toBe(false);
  }
  // The same letters, typed as one character or as two, and the wide ones of a Japanese keyboard.
  for (const [password, same] of [["caf\u00e9 au lait", "cafe\u0301 au lait"], ["ｋｏａｌａ １２３４", "koala 1234"]]) {
    expect(await verify({ hash: await make(password), password: same })).toBe(true);
    expect(await verify({ hash: await make(same), password })).toBe(true);
  }
});

it("calls a damaged entry a wrong password, and says so without repeating it", async () => {
  const good = await hash("correct horse battery"), said = vi.spyOn(console, "error").mockImplementation(() => {});
  const bad = ["", ":", "nonsense", "abc:def", "$argon2id$", good.slice(0, 40), good.slice(0, -5), good.replace("m=19456", "m=0"), good.replace("m=19456", "m=x"), good.replace("v=19", "v=99"), good.replace("argon2id", "argon2"), `${good}$more`, "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy", "\0"];
  for (const h of bad) expect(await verify({ hash: h, password: "correct horse battery" }), h).toBe(false);
  expect(said.mock.calls.flat().join("\n")).not.toContain(good.split("$").at(-1));
});

it("turns away what bots try first, and nothing that somebody thought up", () => {
  for (const p of ["1234567890", "password123", "Password123!", "P@ssw0rd2026", "qwertyuiop", "QWERTYUIOP", "aaaaaaaaaaaa", "abababababab", "iloveyou123", "letmein1234", `${BRAND.name}2026!`, "1q2w3e4r5t", "ｐａｓｓｗｏｒｄ１２３", "sam.taylor", "sam.taylor@example.test"])
    expect([p, easyToGuess(p, "sam.taylor@example.test")]).toEqual([p, true]);
  for (const p of ["correct horse battery", "local-demo-only", "password for the shed", "kookaburra 7 teapot", "Tr0ub4dor&3x", "李小龍 likes gumtrees"]) expect([p, easyToGuess(p, "sam@example.test")]).toEqual([p, false]);
});
