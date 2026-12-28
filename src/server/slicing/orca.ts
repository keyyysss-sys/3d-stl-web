import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capped } from "../capped";
import { env } from "../env";
import { summariseGcode, type GcodeSummary } from "./gcode";
import { STRENGTH_SETTINGS } from "./manifest";

export type SliceInput = {
  stl: Buffer;
  machine: Record<string, unknown>;
  process: Record<string, unknown>;
  filament: Record<string, unknown>;
  strength: keyof typeof STRENGTH_SETTINGS;
  supports: boolean;
  autoOrient: boolean;
  /** Extra process settings. Used by the catalogue renderer, never by quotes. */
  overrides?: Record<string, string>;
};

export type SliceOutput = GcodeSummary & { settings: Record<string, string>; warnings: string[]; gcode: string; project: Buffer };

/** Quotes assume a textured PEI sheet, which suits every material we offer. The slicer's own default is a cold plate that refuses PETG, ABS and nylon. */
const BED_TYPE = "Textured PEI Plate";

/** The slicer looked at the part and said no. Retrying will not help. */
export class SliceRejected extends Error {}
/** The slicer fell over instead of answering. */
export class SlicerCrashed extends Error {}

export function overridesFor(i: Pick<SliceInput, "strength" | "supports" | "overrides">): Record<string, string> {
  return {
    ...STRENGTH_SETTINGS[i.strength],
    enable_support: i.supports ? "1" : "0",
    // One material per job, so a purge tower would only waste time and plastic.
    enable_prime_tower: "0",
    ...i.overrides,
  };
}

/**
 * Runs OrcaSlicer headless in a private temp directory, with a hard limit on its time and its memory.
 * The process gets no secrets: its environment is built from scratch.
 */
export async function runOrca(input: SliceInput): Promise<SliceOutput> {
  const e = env();
  const dir = await mkdtemp(join(tmpdir(), "slice-"));
  try {
    const out = join(dir, "out");
    const home = join(dir, "home");
    await Promise.all([mkdir(out), mkdir(home)]);
    const settings = overridesFor(input);
    await Promise.all([
      writeFile(join(dir, "part.stl"), input.stl),
      writeFile(join(dir, "machine.json"), JSON.stringify(input.machine)),
      writeFile(join(dir, "process.json"), JSON.stringify({ ...input.process, ...settings, curr_bed_type: BED_TYPE })),
      writeFile(join(dir, "filament.json"), JSON.stringify(input.filament)),
    ]);
    const args = [
      "--slice", "0",
      "--arrange", "1",
      "--orient", input.autoOrient ? "1" : "0",
      "--load-settings", `${join(dir, "machine.json")};${join(dir, "process.json")}`,
      "--load-filaments", join(dir, "filament.json"),
      "--outputdir", out,
      "--export-3mf", "job.3mf",
      join(dir, "part.stl"),
    ];
    const { code, signal, timedOut, log } = await run(e.ORCA_BIN, args, dir, {
      HOME: home, XDG_CONFIG_HOME: home, XDG_RUNTIME_DIR: home, LC_ALL: "C", PATH: "/usr/bin:/bin", LD_LIBRARY_PATH: e.ORCA_LIB_DIR,
    }, e.SLICE_TIMEOUT_SECONDS * 1000);
    if (timedOut) throw new SliceRejected(`Slicing took longer than ${e.SLICE_TIMEOUT_SECONDS} seconds.`);
    const result = await readFile(join(out, "result.json"), "utf8").then((t) => JSON.parse(t) as { return_code: number; error_string: string; sliced_plates?: { warning_message?: string }[] }, () => null);
    if (!result) throw new SlicerCrashed(`OrcaSlicer ${signal ? `was stopped by ${signal}` : `exited with ${code}`} and gave no result. ${log.slice(-400)}`.trim());
    if (result.return_code !== 0) throw new SliceRejected(result.error_string || `OrcaSlicer returned ${result.return_code}`);
    const plates = (await readdir(out)).filter((f) => f.endsWith(".gcode"));
    if (plates.length !== 1) throw new SliceRejected("The part does not fit on one build plate.");
    const gcode = await readFile(join(out, plates[0]), "utf8");
    return {
      ...figures(gcode),
      settings,
      warnings: (result.sliced_plates ?? []).map((p) => p.warning_message ?? "").filter(Boolean),
      gcode,
      project: await readFile(join(out, "job.3mf")),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A part with almost nothing in it prints in no time and weighs nothing, as far as the slicer can say. Asking again gives the same answer. */
function figures(gcode: string): GcodeSummary {
  try { return summariseGcode(gcode); } catch (e) { throw new SliceRejected((e as Error).message); }
}

function run(bin: string, args: string[], cwd: string, childEnv: Record<string, string>, timeoutMs: number) {
  return new Promise<{ code: number | null; signal: string | null; timedOut: boolean; log: string }>((resolve, reject) => {
    const child = spawn(...capped(bin, args), { cwd, env: childEnv as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    let timedOut = false;
    const keep = (b: Buffer) => { log = (log + b.toString("utf8")).slice(-4000); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.on("error", (err) => { clearTimeout(timer); reject(err); });
    child.on("close", (code, signal) => { clearTimeout(timer); resolve({ code, signal, timedOut, log }); });
  });
}
