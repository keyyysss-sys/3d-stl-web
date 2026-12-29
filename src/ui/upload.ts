export type Purpose = "model" | "photo" | "attachment" | "portfolio" | "delivery";
export type Uploaded = { id: string; filename: string; bytes: number };
export class UploadError extends Error {}

const json = async <T,>(url: string, body?: unknown): Promise<T> => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).catch(() => null);
  if (!r) throw new UploadError("You seem to be offline. Check your connection and try again.");
  const data = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !data) throw new UploadError(data?.error ?? "The upload did not work. Please try again.");
  return data;
};

/** The first thing a browser does here is what gets it its private number. Several files at once would get one each, and only the last would stay. So they ask one after the other. */
let turn: Promise<unknown> = Promise.resolve();
function reserve(file: File, purpose: Purpose) {
  const mine = turn.then(() => json<{ id: string; upload: { url: string; method: "PUT"; headers: Record<string, string> } }>("/api/files", { filename: file.name, bytes: file.size, purpose }));
  turn = mine.catch(() => {});
  return mine;
}

/** Reserve, send, confirm. The bytes go straight to storage, so a large model does not pass through the app. */
export async function uploadFile(file: File, purpose: Purpose, onProgress?: (part: number) => void): Promise<Uploaded> {
  const { id, upload } = await reserve(file, purpose);
  await new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(upload.method, upload.url);
    for (const [k, v] of Object.entries(upload.headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => (x.status < 300 ? resolve() : reject(new UploadError("The upload was cut off. Please try again.")));
    x.onerror = () => reject(new UploadError("The upload was interrupted. Check your connection and try again."));
    x.send(file);
  });
  const done = await json<{ id: string; filename: string; bytes: number }>(`/api/files/${id}/complete`);
  return { id: done.id, filename: done.filename, bytes: done.bytes };
}
