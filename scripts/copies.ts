/**
 * Every six hours, copies new files out of the bucket and looks whether the nightly copy of the database was made. compose.yaml runs it
 * beside `scripts/backup.sh`. Whatever goes wrong is sent to SUPPORT_EMAIL, because a backup that stopped looks just like one that works.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { describeError } from "../src/lib/describe-error";
import { count } from "../src/lib/format";
import { copyFiles, lateCopy } from "../src/server/copies";
import { tellStaff } from "../src/server/email/outbox";
import { db } from "../src/server/db";
import { env } from "../src/server/env";

const log = (level: string, msg: string, extra: object = {}) => console.log(JSON.stringify({ level, msg, at: new Date().toISOString(), ...extra }));
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => process.exit(0));

for (;;) {
  // The first copy of the database is made when everything starts, so give it a quarter of an hour.
  await sleep(15 * 60_000);
  const wrong: string[] = [];
  // Where files are on this machine's own disk, a second copy beside them would only fill it.
  if (env().STORAGE_DRIVER === "s3") await copyFiles("/copies").then((r) => {
    log("info", "copied files", r);
    if (r.lost) wrong.push(`${count(r.lost, "file")} could not be copied, because the bucket does not have them.`);
  }, (e) => { wrong.push(`Files could not be copied: ${describeError(e)}`); });
  const late = await lateCopy("/backups").catch((e) => describeError(e));
  if (late) wrong.push(late);
  if (wrong.length) {
    log("error", "backups need somebody", { wrong });
    await tellStaff(db, {
      kind: "staff-backup", dedupeKey: `staff-backup:${new Date().toISOString().slice(0, 10)}`, subject: "The backups need somebody",
      body: [...wrong, "Until this works again, anything that goes wrong with the database or the files could be for good.", "On the server, docker compose logs backup copies says why."],
    }).catch((e) => log("error", "could not write an email about it", { error: describeError(e) }));
  }
  await sleep(6 * 3600_000 - 15 * 60_000);
}
