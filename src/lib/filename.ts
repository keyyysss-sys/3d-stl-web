/** The name someone gave their file, minus anything that could hide its real type or break a header or a path. */
export function cleanName(raw: string): string {
  const name = raw.normalize("NFC").split(/[\\/]/).pop()!.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "").replace(/\s+/g, " ").trim();
  // Cut from the front, so the ending that says what it is survives.
  return [...name].slice(-120).join("") || "file";
}

/** Says how a browser should treat a file and what to call it. Old readers get plain letters, the rest get the real name (RFC 6266). */
export function disposition(kind: "inline" | "attachment", name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const full = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${plain}"; filename*=UTF-8''${full}`;
}
