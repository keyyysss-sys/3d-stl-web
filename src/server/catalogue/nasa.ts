import type { SourceAdapter, SourceItem } from "./sync";

const REPO = "nasa/NASA-3D-Resources";
const BRANCH = "master";
const TREE = `https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`;
const raw = (path: string) => `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${path.split("/").map(encodeURIComponent).join("/")}`;
const page = (path: string) => `https://github.com/${REPO}/tree/${BRANCH}/${path.split("/").map(encodeURIComponent).join("/")}`;
/** NASA does not allow its logos or insignia to be used on products. */
const EXCLUDED = /\b(logo|insignia|meatball|worm|seal|patch|emblem)\b/i;
const MAX_BYTES = 40 * 1024 * 1024;

export type TreeEntry = { path: string; type: string; size?: number; sha: string };

const LAND = /\b(landing site|rover path|crater|craters|region|marineris|tharsis|rheasilvia|numisia)\b/i;
/** NASA names folders "Place - Feature". People read it the other way round. */
export function tidyName(folder: string): string {
  const [a, b] = folder.replace(/_/g, " ").replace(/\s+/g, " ").trim().split(" - ");
  if (a === "Block Island") return "Block Island meteorite, Mars";
  const name = !b ? a : /^Apollo/.test(a) ? `${a} ${b}` : `${b}, ${a}`;
  return name.replace(/Landing Site|Rover Path/g, (w) => w.toLowerCase());
}
const summaryOf = (name: string) => LAND.test(name) ? "A terrain model published by NASA." : /^Asteroid\b/.test(name) ? "The shape of a real asteroid, published by NASA." : "A printable model published by NASA.";

const tintOf = (name: string) => /Mars|Curiosity|Spirit|Opportunity|Gale/.test(name) ? "#e3b497" : /Moon|Apollo/.test(name) ? "#d3d6d9" : "#b9c8d6";

/** One listing per folder: the largest printable STL we can fetch, plus the folder's own picture. */
export function itemsFromTree(tree: TreeEntry[]): SourceItem[] {
  const folders = Map.groupBy(tree.filter((t) => t.type === "blob" && /^3D Printing\//.test(t.path)), (t) => t.path.split("/").slice(0, 2).join("/"));
  const items: SourceItem[] = [];
  for (const [folder, files] of folders) {
    const name = folder.split("/")[1];
    const models = files.filter((f) => /\.stl$/i.test(f.path) && (f.size ?? 0) > 1000 && (f.size ?? 0) <= MAX_BYTES);
    // A folder of many parts is a kit, and one part of a kit is not a useful thing to print.
    if (!name || EXCLUDED.test(name) || models.length !== 1) continue;
    const image = files.filter((f) => /\.(png|jpe?g)$/i.test(f.path) && (f.size ?? 0) > 5000).sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0];
    items.push({
      ref: folder, revision: models[0].sha, title: tidyName(name), summary: summaryOf(tidyName(name)), tint: tintOf(tidyName(name)), creatorName: "NASA", creatorUrl: "https://github.com/nasa/NASA-3D-Resources",
      sourceUrl: page(folder), licenceId: "nasa", categoryId: "learn", modelUrl: raw(models[0].path), modelName: models[0].path.split("/").pop()!, imageUrl: image ? raw(image.path) : null, imageNote: "Picture published by NASA with the model",
    });
  }
  return items.sort((a, b) => a.ref.localeCompare(b.ref));
}

export const nasaAdapter: SourceAdapter = {
  id: "nasa",
  async list(fetcher) {
    const r = await fetcher(TREE, { headers: { accept: "application/vnd.github+json", "user-agent": "design-library-sync" }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`GitHub returned ${r.status} for the file list`);
    const body = (await r.json()) as { tree: TreeEntry[]; truncated: boolean };
    return itemsFromTree(body.tree);
  },
};
