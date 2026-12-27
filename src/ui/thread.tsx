import Link from "@/ui/link";
import { after } from "next/server";
import { cx } from "@/lib/cx";
import { fileSize, when } from "@/lib/format";
import { whole } from "@/lib/typed";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { markRead, readThread } from "@/server/messages/service";
import { Contact } from "./clauses";
import { Composer } from "./composer";
import { one } from "./searched";

/** A conversation between the two people on a job. Kept with the job, so nothing is agreed out of sight. `here` is the address of the page it is on, and `page` is how far back that address says to go. */
export async function Thread({ threadId, empty, here, page }: { threadId: string; empty: string; here: string; page: string | string[] | undefined }) {
  const v = await getViewer();
  const t = await readThread(v, threadId, whole(one(page), 1, 500)), some = t.messages.length, back = (n: number) => `${here}${here.includes("?") ? "&" : "?"}messages=${n}#messages`;
  after(() => markRead(v, threadId).catch(() => {}));
  const customer = ("customerName" in t.subject ? t.subject.customerName : t.subject.name).split(" ")[0] || "the customer";
  return (
    <div>
      {some < t.total && <p className="mb-6 text-sm">{t.page === 1 ? `Only the newest ${some} of ${t.total} messages are here.` : `Messages ${t.first} to ${t.first + some - 1} of ${t.total}.`}{t.first > 1 && <> <Link href={back(t.page + 1)} className="link font-bold">Show earlier messages</Link></>}</p>}
      {some ? (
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
      {t.ended && <p className={cx("text-ash", some > 0 && "mt-6")}>{t.ended}</p>}
      {t.side !== "staff" && env().SUPPORT_EMAIL && t.messages.some((m) => !m.mine) && <p className="mt-6 text-sm text-ash">Did they threaten or insult you, or ask for something illegal? Write to <Contact />, and a person here looks at it.</p>}
      {/* A new message goes at the end, so it is written where the end is. */}
      {t.page > 1 ? <p className="mt-6 text-sm"><Link href={back(t.page - 1)} className="link font-bold">Show newer messages</Link></p>
        : t.side !== "staff" && !t.ended && <Composer key={t.total} threadId={threadId} to={t.side === "customer" ? t.provider.name : customer} />}
    </div>
  );
}
