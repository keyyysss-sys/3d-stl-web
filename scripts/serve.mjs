/**
 * Starts the site as several copies behind one address, because one copy uses only one processor core. Node hands each new
 * connection to the next copy. WEB_COPIES says how many, and without it there is one for every core, up to four.
 */
import cluster from "node:cluster";
import http from "node:http";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { ready } from "./ready.mjs";

const copies = Math.max(1, Math.floor(Number(process.env.WEB_COPIES)) || Math.min(4, availableParallelism()));
const log = (level, msg, more) => console.log(JSON.stringify({ level, msg, ...more }));
// A log that cannot be written, for example because the disk is full, must not stop the site.
for (const out of [process.stdout, process.stderr]) out.on("error", () => {});
// A proxy keeps connections open to use again, Caddy for two minutes. If we closed one first, a payment sent down it just then would fail.
process.env.KEEP_ALIVE_TIMEOUT ??= "130000";

let changedAt = 0;
/**
 * Each copy remembers lists of designs and makers by itself. When one of them hears that something changed, it tells the others, so
 * a design that was taken down is gone from all of them at once.
 */
function tellOthers() {
  const { tagsManifest } = createRequire(import.meta.url)("next/dist/server/lib/incremental-cache/tags-manifest.external.js"), keep = tagsManifest.set.bind(tagsManifest);
  const note = (tag, when) => { changedAt = Date.now(); return keep(tag, when); };
  tagsManifest.set = (tag, when) => { process.send?.({ changed: [tag, when] }); return note(tag, when); };
  process.on("message", (m) => { if (m?.changed) note(...m.changed); });
}

if (cluster.isWorker || copies === 1) {
  tellOthers();
  const create = http.createServer;
  http.createServer = (...args) => create(...args.map((a) => (typeof a === "function" ? ready(a, { changedAt: () => changedAt }) : a)));
  await import("./server.js");
} else {
  let stopping = false, early = 0;
  const start = () => {
    const at = Date.now();
    cluster.fork().on("exit", (code, signal) => {
      if (stopping) return;
      // One that stops right after it started will do so again. Better that Docker sees it than that it goes on for ever.
      early = Date.now() - at < 10_000 ? early + 1 : 0;
      log("error", "a copy of the site stopped", { code, signal });
      if (early >= copies * 3) process.exit(1);
      setTimeout(start, 500);
    });
  };
  cluster.on("message", (from, m) => { if (m?.changed) for (const w of Object.values(cluster.workers)) if (w !== from && w.isConnected()) w.send(m); });
  for (let i = 0; i < copies; i++) start();
  for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { stopping = true; for (const w of Object.values(cluster.workers)) w.process.kill(s); });
  log("info", "site started", { copies });
}
