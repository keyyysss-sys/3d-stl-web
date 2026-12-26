import { randomBytes } from "node:crypto";

/** Time-ordered UUID (v7). Good btree locality, does not leak row counts. */
export function uuidv7(now = Date.now()): string {
  const b = randomBytes(16);
  b[0] = (now / 2 ** 40) & 0xff;
  b[1] = (now / 2 ** 32) & 0xff;
  b[2] = (now / 2 ** 24) & 0xff;
  b[3] = (now / 2 ** 16) & 0xff;
  b[4] = (now / 2 ** 8) & 0xff;
  b[5] = now & 0xff;
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Unambiguous alphabet: no 0/O, 1/I/L, or vowels that could spell something. */
const CODE_ALPHABET = "23456789BCDFGHJKMNPQRTVWXZ";

/** Human-readable reference such as `P-7K3M9Q4T`, read aloud over a counter without mistakes. */
export function humanCode(prefix: string, length = 8): string {
  const bytes = randomBytes(length * 2);
  let out = "";
  for (let i = 0; out.length < length; i++) {
    // Rejection sampling keeps the distribution uniform.
    const v = bytes[i % bytes.length];
    if (v < CODE_ALPHABET.length * 9) out += CODE_ALPHABET[v % CODE_ALPHABET.length];
    if (i >= bytes.length - 1 && out.length < length) return humanCode(prefix, length);
  }
  return `${prefix}-${out}`;
}

export function secretToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
