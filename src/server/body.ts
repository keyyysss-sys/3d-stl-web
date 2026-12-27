import { Refused } from "./errors";

/** Reads what somebody sent, up to a limit. `req.text()` has none, so one request could fill the memory. */
export async function textOf(req: Request, most: number): Promise<string> {
  const big = () => new Refused("That is more than we take in one go.", 413);
  if (Number(req.headers.get("content-length") ?? 0) > most) throw big();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > most) throw big();
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** The same for a few settings in JSON. */
export async function jsonOf(req: Request, most = 16 * 1024): Promise<unknown> {
  const text = await textOf(req, most);
  try {
    return JSON.parse(text);
  } catch {
    throw new Refused("That request was not in the expected form.", 400);
  }
}
