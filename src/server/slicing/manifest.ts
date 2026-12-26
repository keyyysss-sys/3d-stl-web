import type { schema } from "../db";

type Quality = (typeof schema.quality.enumValues)[number];
type Strength = (typeof schema.strength.enumValues)[number];

export const SLICER = "OrcaSlicer";
/** Pinned. A new version means rebuilding profiles, which produces new hashes and new quotes. */
export const SLICER_VERSION = "2.5.4";
export const PROFILE_TAG = "v2.5.4";
export const PROFILE_COMMIT = "74449c731fb5ebcbb13dd950aa2016feef83a76c";
export const PROFILE_REPO = "https://github.com/OrcaSlicer/OrcaSlicer";

type Entry = {
  vendor: string;
  machine: string;
  process: Record<Quality, string>;
  filament: Record<string, string>;
  /** Differences from the shipped profile, each with its reason. They are part of the hash. */
  adapt?: { machine: Record<string, unknown>; why: string };
};

const bambu = {
  vendor: "BBL",
  process: { fast: "0.28mm Extra Draft @BBL X1C", standard: "0.20mm Standard @BBL X1C", fine: "0.12mm Fine @BBL X1C" },
  filament: {
    pla: "Generic PLA",
    petg: "Generic PETG",
    tpu: "Generic TPU",
    abs: "Generic ABS",
    asa: "Generic ASA",
    pc: "Generic PC",
    "pla-cf": "Generic PLA-CF",
    "petg-cf": "Generic PETG-CF @BBL X1C",
    "pa-cf": "Generic PA-CF",
  },
};

/** Which shipped profile to use for each printer at its 0.4 mm nozzle. Names must match the tag exactly. */
export const PROFILES: Record<string, Entry> = {
  "bambu-x1-carbon": { ...bambu, machine: "Bambu Lab X1 Carbon 0.4 nozzle" },
  "bambu-p1s": { ...bambu, machine: "Bambu Lab P1S 0.4 nozzle", filament: { ...bambu.filament, pc: "Generic PC @BBL P1S" } },
  "prusa-mk4s": {
    vendor: "Prusa",
    // The MK4S ships with the high-flow nozzle.
    machine: "Prusa MK4S HF0.4 nozzle",
    process: { fast: "0.28mm DRAFT @MK4S HF0.4", standard: "0.20mm SPEED @MK4S HF0.4", fine: "0.15mm SPEED @MK4S HF0.4" },
    filament: {
      pla: "Generic PLA @Prusa MK4S HF0.4",
      petg: "Generic PETG @Prusa MK4S HF0.4",
      tpu: "Generic TPU @Prusa MK4S",
      abs: "Generic ABS @Prusa MK4S HF0.4",
      asa: "Generic ASA @Prusa MK4S HF0.4",
      pc: "Prusament PC Blend @MK4S HF0.4",
    },
  },
  "anycubic-kobra-3": {
    vendor: "Anycubic",
    machine: "Anycubic Kobra 3 0.4 nozzle",
    process: {
      fast: "0.28mm SuperDraft @Anycubic Kobra 3 0.4 nozzle",
      standard: "0.20mm Standard @Anycubic Kobra 3 0.4 nozzle",
      fine: "0.12mm Detail @Anycubic Kobra 3 0.4 nozzle",
    },
    filament: { pla: "Generic PLA @Anycubic", petg: "Generic PETG @Anycubic", tpu: "Generic TPU @Anycubic Kobra 3 0.4 nozzle" },
    adapt: {
      machine: { bed_exclude_area: [], printable_area: ["2x2", "253x2", "253x253", "2x253"] },
      why: "The shipped profile marks a 2 mm border as a frame-shaped keep-out zone. The command line treats that frame as covering the whole bed and refuses every part, so the same border is expressed as a smaller printable area.",
    },
  },
  "creality-k1": {
    vendor: "Creality",
    machine: "Creality K1 (0.4 nozzle)",
    process: { fast: "0.24mm Draft @Creality K1 (0.4 nozzle)", standard: "0.20mm Standard @Creality K1 (0.4 nozzle)", fine: "0.12mm Fine @Creality K1 (0.4 nozzle)" },
    filament: { pla: "Generic PLA @Creality", petg: "Generic PETG @Creality", tpu: "Generic TPU @Creality", abs: "Generic ABS @Creality" },
  },
  "creality-k1c": {
    vendor: "Creality",
    machine: "Creality K1C 0.4 nozzle",
    process: { fast: "0.24mm Draft @Creality K1C", standard: "0.20mm Standard @Creality K1C", fine: "0.12mm Fine @Creality K1C" },
    filament: {
      pla: "Generic PLA @K1C-all",
      petg: "Generic PETG @K1C-all",
      tpu: "Generic TPU @K1C-all",
      abs: "Generic ABS @K1C-all",
      asa: "Generic ASA @K1C-all",
      "pla-cf": "Generic PLA-CF @K1C-all",
      "pa-cf": "Generic PA-CF @K1C-all",
    },
  },
  "elegoo-centauri-carbon": {
    vendor: "Elegoo",
    machine: "Elegoo Centauri Carbon 0.4 nozzle",
    process: { fast: "0.28mm Extra Draft @Elegoo CC 0.4 nozzle", standard: "0.20mm Standard @Elegoo CC 0.4 nozzle", fine: "0.12mm Fine @Elegoo CC 0.4 nozzle" },
    filament: {
      pla: "Elegoo PLA @ECC",
      petg: "Elegoo PETG @ECC",
      tpu: "Elegoo TPU 95A @ECC",
      abs: "Elegoo ABS @ECC",
      asa: "Elegoo ASA @ECC",
      "pla-cf": "Elegoo PLA-CF @ECC",
      "petg-cf": "Generic PETG-CF @Elegoo Centauri",
    },
  },
};

export const NOZZLE_MM = 0.4;

/** What the plain-language strength choice changes. Speeds and flow stay as the profile sets them. */
export const STRENGTH_SETTINGS: Record<Strength, Record<string, string>> = {
  display: { wall_loops: "2", sparse_infill_density: "10%" },
  everyday: { wall_loops: "3", sparse_infill_density: "15%" },
  strong: { wall_loops: "5", sparse_infill_density: "40%", sparse_infill_pattern: "gyroid" },
};
