/**
 * Runs in its own process with a memory cap, because the file came from a stranger.
 * argv: input path, format, output STL path. Prints one JSON line.
 */
import { readFile, writeFile } from "node:fs/promises";
import { analyseMesh, toBinaryStl } from "../src/server/mesh/analyse";
import { readMesh } from "../src/server/mesh/read";
import { MeshError, type ModelFormat } from "../src/server/mesh/types";

const [input, format, output] = process.argv.slice(2);
try {
  const mesh = await readMesh(await readFile(input), format as ModelFormat);
  const report = analyseMesh(mesh);
  await writeFile(output, toBinaryStl(mesh, report.flipped));
  console.log(JSON.stringify({ report }));
} catch (e) {
  if (!(e instanceof MeshError)) throw e;
  console.log(JSON.stringify({ rejected: { code: e.code, message: e.message } }));
}
