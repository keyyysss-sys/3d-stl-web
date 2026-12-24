import { cx } from "@/lib/cx";
import { fileSize, size } from "@/lib/format";
import { Viewer } from "./viewer";

type BriefFile = { id: string; filename: string; bytes: number; contentType: string; meshId: string | null; size: [number, number, number] | null };

/** The photos and files on a brief, shown large, because they usually say more than the words do. */
export function BriefFiles({ files, hidden }: { files: BriefFile[]; hidden?: boolean }) {
  if (hidden) return files.length ? <p className="max-w-prose text-ash">The customer’s photos and files are only open to designers who can still take the job.</p> : null;
  const pics = files.filter((f) => f.contentType.startsWith("image/")), models = files.filter((f) => f.meshId && f.size), rest = files.filter((f) => !pics.includes(f));
  if (!files.length) return <p className="text-ash">No photos or files with this one.</p>;
  return (
    <div className="grid gap-4">
      {pics.length > 0 && (
        <ul className={cx("grid gap-3 sm:gap-4", pics.length > 1 && "grid-cols-2", pics.length > 2 && "[&>li:first-child]:col-span-2")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- private file, served with the reader's cookie */}
          {pics.map((f, i) => <li key={f.id}><a href={`/api/files/${f.id}`} className="block"><img src={`/api/files/${f.id}`} alt={f.filename} className={cx("w-full rounded-picture bg-road", pics.length === 1 || (i === 0 && pics.length > 2) ? "max-h-[30rem] object-contain" : "aspect-[4/3] object-cover")} /></a></li>)}
        </ul>
      )}
      {models.map((f) => <Viewer key={f.id} className="aspect-[4/3] rounded-picture sm:aspect-[16/9]" meshId={f.meshId!} size={f.size!} label={`3D view of ${f.filename}. Drag or use the arrow keys to turn it.`} />)}
      {rest.length > 0 && <ul className="grid gap-1.5 text-sm">{rest.map((f) => <li key={f.id}><a className="link font-bold break-all" href={`/api/files/${f.id}`} download>Download {f.filename}</a> <span className="figures text-ash">{fileSize(f.bytes)}{f.size && `, ${size(...f.size)}`}</span></li>)}</ul>}
    </div>
  );
}
