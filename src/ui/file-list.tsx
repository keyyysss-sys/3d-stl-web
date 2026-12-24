import { fileSize } from "@/lib/format";

/** Private attachments: pictures as thumbnails, everything else as a named download. */
export function FileList({ files, className }: { files: { id: string; filename: string; bytes: number; contentType: string }[]; className?: string }) {
  const pics = files.filter((f) => f.contentType.startsWith("image/")), rest = files.filter((f) => !f.contentType.startsWith("image/"));
  if (!files.length) return null;
  return (
    <div className={className}>
      {pics.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- private file, served with the reader's cookie */}
          {pics.map((f) => <li key={f.id}><a href={`/api/files/${f.id}`} className="block"><img src={`/api/files/${f.id}`} alt={f.filename} className="size-28 rounded-picture object-cover" /></a></li>)}
        </ul>
      )}
      {rest.length > 0 && <ul className="mt-3 grid gap-1 text-sm">{rest.map((f) => <li key={f.id}><a className="link break-all" href={`/api/files/${f.id}`} download>{f.filename}</a> <span className="figures text-ash">{fileSize(f.bytes)}</span></li>)}</ul>}
    </div>
  );
}
