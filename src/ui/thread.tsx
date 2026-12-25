import { after } from "next/server";
import { cx } from "@/lib/cx";
import { fileSize, when } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { markRead, readThread } from "@/server/messages/service";
import { Composer } from "./composer";

/** A conversation between the two people on a job. Kept with the job, so nothing is agreed out of sight. */
export async function Thread({ threadId, empty }: { threadId: string; empty: string }) {
  const v = await getViewer();
  const t = await readThread(v, threadId);
  after(() => markRead(v, threadId).catch(() => {}));
  const customer = ("customerName" in t.subject ? t.subject.customerName : t.subject.name).split(" ")[0] || "the customer";
  return (
    <div>
      {t.messages.length ? (
        <ol className="grid gap-5">
          {t.messages.map((m) => (
            <li key={m.id} className={cx("max-w-[34rem] border-l-[3px] pl-4", m.mine ? "border-line" : "border-ink")}>
              <p className="text-sm"><b>{m.mine ? "You" : m.sender === "customer" ? customer : t.provider.name}</b> <time className="text-ash" dateTime={m.at.toISOString()}>{when(m.at)}</time></p>
              {m.body && <p className="mt-1 font-text text-[1.0625rem] leading-relaxed whitespace-pre-line">{m.body}</p>}
              {m.files.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {m.files.map((f) => (
                    <li key={f.id}>
                      {f.contentType.startsWith("image/")
                        // eslint-disable-next-line @next/next/no-img-element -- private file, served with the reader's cookie
                        ? <a href={`/api/files/${f.id}`}><img src={`/api/files/${f.id}`} alt={f.filename} className="size-28 rounded-picture object-cover" /></a>
                        : <a href={`/api/files/${f.id}`} className="link text-sm">{f.filename} <span className="text-ash">{fileSize(f.bytes)}</span></a>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      ) : !t.ended && <p className="text-ash">{empty}</p>}
      {t.ended && <p className={cx("text-ash", t.messages.length > 0 && "mt-6")}>{t.ended}</p>}
      {t.side !== "staff" && !t.ended && <Composer key={t.messages.length} threadId={threadId} to={t.side === "customer" ? t.provider.name : customer} />}
    </div>
  );
}
