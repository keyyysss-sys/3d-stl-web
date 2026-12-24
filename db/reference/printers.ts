import type { schema } from "../../src/server/db";

type Model = typeof schema.printerModels.$inferInsert;
type Fact = Omit<typeof schema.printerModelFacts.$inferInsert, "id" | "modelId">;
type Support = { materialId: string; support: "stock" | "needs_upgrade" | "not_supported"; requirement?: string };

const CHECKED = "2026-12-24";
const f = (field: string, value: string, sourceType: Fact["sourceType"], sourceUrl: string, extra?: Partial<Fact>): Fact => ({ field, value, sourceType, sourceUrl, checkedOn: CHECKED, ...extra });
const stock = (...ids: string[]): Support[] => ids.map((materialId) => ({ materialId, support: "stock" }));
const profileUrl = (vendor: string) => `https://github.com/OrcaSlicer/OrcaSlicer/tree/v2.5.4/resources/profiles/${vendor}/machine`;

/**
 * Every figure comes from the manufacturer page listed beside it. Where sources disagree the
 * smaller or more cautious figure is used and both stay on record.
 */
export const PRINTERS: { model: Model; facts: Fact[]; materials: Support[] }[] = [
  {
    model: {
      id: "bambu-p1s", manufacturer: "Bambu Lab", model: "P1S",
      buildX: 256, buildY: 256, buildZ: 256, usableX: 256, usableY: 256, usableZ: 250,
      maxNozzleC: 300, maxBedC: 100, enclosure: "enclosed", filtration: "carbon",
      stockNozzle: "0.4 mm stainless steel", stockNozzleHardened: false,
      limitations: "Carbon and glass fibre filaments need a hardened steel hot end and extruder gear.",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "256 × 256 × 256 mm", "manufacturer_store", "https://us.store.bambulab.com/products/p1s", { conflicts: true }),
      f("build_volume", "256 × 256 × 250 mm", "slicer_profile", profileUrl("BBL"), { conflicts: true, note: "The slicer limits height to 250 mm, so we quote against 250." }),
      f("print_volume_limits", "Exclusion areas and height limits explained", "manufacturer_support", "https://wiki.bambulab.com/en/knowledge-sharing/print-volume-limitations"),
      f("temperatures", "Hot end 300 °C, bed 100 °C", "manufacturer_store", "https://us.store.bambulab.com/products/p1s"),
      f("materials", "PLA, PETG, TPU ideal. ABS, ASA, PA, PC capable. Fibre-filled needs hardened parts.", "manufacturer_support", "https://wiki.bambulab.com/en/p1/manual/faq"),
      f("comparison", "Enclosed with activated carbon filter", "manufacturer_spec", "https://bambulab.com/en-us/compare"),
    ],
    materials: [
      ...stock("pla", "petg", "tpu", "abs", "asa", "pc"),
      ...["pla-cf", "petg-cf", "pa-cf"].map((materialId): Support => ({ materialId, support: "needs_upgrade", requirement: "Hardened steel hot end and hardened extruder gear" })),
    ],
  },
  {
    model: {
      id: "bambu-x1-carbon", manufacturer: "Bambu Lab", model: "X1 Carbon",
      buildX: 256, buildY: 256, buildZ: 256, usableX: 256, usableY: 256, usableZ: 250,
      maxNozzleC: 300, maxBedC: 110, enclosure: "enclosed", filtration: "carbon",
      stockNozzle: "0.4 mm hardened steel", stockNozzleHardened: true,
      limitations: "",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "256 × 256 × 256 mm", "manufacturer_spec", "https://public-cdn.bambulab.com/store/bambulab-X1-carbon-tech-specs.pdf", { conflicts: true }),
      f("build_volume", "256 × 256 × 250 mm", "slicer_profile", profileUrl("BBL"), { conflicts: true, note: "The slicer limits height to 250 mm, so we quote against 250." }),
      f("bed_temperature", "110 °C at 220 V, 120 °C at 110 V", "manufacturer_spec", "https://public-cdn.bambulab.com/store/X1-Carbon%20tech%20specs.pdf", { note: "Australia is 230 V, so 110 °C applies." }),
      f("nozzle", "Hardened steel, 300 °C", "manufacturer_store", "https://us.store.bambulab.com/collections/3d-printer/products/x1-carbon"),
      f("materials", "PLA, PETG, TPU, ABS, ASA, PA, PC and carbon or glass fibre filaments", "manufacturer_spec", "https://bambulab.com/en-us/x1"),
    ],
    materials: stock("pla", "petg", "tpu", "abs", "asa", "pc", "pla-cf", "petg-cf", "pa-cf"),
  },
  {
    model: {
      id: "prusa-mk4s", manufacturer: "Prusa Research", model: "MK4S",
      buildX: 250, buildY: 210, buildZ: 220, usableX: 250, usableY: 210, usableZ: 220,
      maxNozzleC: 290, maxBedC: 120, enclosure: "optional", filtration: "optional",
      stockNozzle: "0.4 mm high-flow brass", stockNozzleHardened: false,
      limitations: "ABS and ASA need the Original Prusa Enclosure with its filtration add-on.",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "250 × 210 × 220 mm", "manufacturer_store", "https://www.prusa3d.com/product/original-prusa-mk4s-3d-printer/"),
      f("temperatures", "Nozzle 290 °C, bed 120 °C", "manufacturer_store", "https://www.prusa3d.com/product/original-prusa-mk4s-3d-printer/#specs"),
      f("enclosure", "Optional enclosure, up to 45 °C inside, with optional filtration", "manufacturer_store", "https://www.prusa3d.com/en/product/original-prusa-mk4s-enclosure-bundle-4/"),
      f("materials", "PLA, PETG, Flex, PVA, PC, PP, CPE and PVB as shipped. ABS, ASA, HIPS and PA with the enclosure.", "manufacturer_support", "https://help.prusa3d.com/article/faq-frequently-asked-questions_1932"),
      f("nozzle", "Ships with the high-flow nozzle", "manufacturer_support", "https://blog.prusa3d.com/the-original-prusa-mk4s-is-here_100605/"),
    ],
    materials: [
      ...stock("pla", "petg", "tpu", "pc"),
      { materialId: "abs", support: "needs_upgrade", requirement: "Original Prusa Enclosure with filtration" },
      { materialId: "asa", support: "needs_upgrade", requirement: "Original Prusa Enclosure with filtration" },
    ],
  },
  {
    model: {
      id: "anycubic-kobra-3", manufacturer: "Anycubic", model: "Kobra 3",
      buildX: 250, buildY: 250, buildZ: 260, usableX: 250, usableY: 250, usableZ: 260,
      maxNozzleC: 300, maxBedC: 110, enclosure: "open", filtration: "none",
      stockNozzle: "0.4 mm brass", stockNozzleHardened: false,
      limitations: "Anycubic lists PLA, PETG and TPU only. TPU cannot be fed through the ACE Pro unit.",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "250 × 250 × 260 mm", "manufacturer_store", "https://store.anycubic.com/collections/fdm-printer/products/anycubic-kobra-3", { conflicts: true }),
      f("build_volume", "255 × 255 × 260 mm", "slicer_profile", profileUrl("Anycubic"), { conflicts: true, note: "255 mm is the figure for the later V2, so we use 250." }),
      f("temperatures", "Nozzle 300 °C, bed 110 °C", "manufacturer_store", "https://ca.anycubic.com/products/kobra-3"),
      f("materials", "PLA, PETG, TPU", "manufacturer_support", "https://wiki.anycubic.com/en/fdm-3d-printer/kobra-3-combo/quick-start-guide"),
    ],
    materials: [
      ...stock("pla", "petg", "tpu"),
      ...["abs", "asa", "pc"].map((materialId): Support => ({ materialId, support: "not_supported", requirement: "Not on Anycubic's list for this printer" })),
    ],
  },
  {
    model: {
      id: "elegoo-centauri-carbon", manufacturer: "Elegoo", model: "Centauri Carbon",
      buildX: 256, buildY: 256, buildZ: 256, usableX: 256, usableY: 256, usableZ: 256,
      maxNozzleC: 320, maxBedC: 110, enclosure: "enclosed", filtration: "unconfirmed",
      stockNozzle: "0.4 mm brass with hardened steel tip", stockNozzleHardened: true,
      limitations: "We could not confirm whether an air filter is fitted as standard, so owners confirm their own.",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "256 × 256 × 256 mm", "manufacturer_store", "https://au.elegoo.com/products/centauri-carbon"),
      f("temperatures", "Nozzle 320 °C, bed 110 °C, fully enclosed", "manufacturer_spec", "https://www.elegoo.com/pages/elegoo-centauri-carbon"),
      f("materials", "PLA, PETG, TPU and PLA-CF ideal. ABS, ASA and PETG-CF in the next tier.", "manufacturer_support", "https://wiki.elegoo.com/cc2c/elegoo_centauri_spec_comparison_tabs.xlsx"),
      f("filtration", "Not stated on any page we checked", "manufacturer_spec", "https://us.elegoo.com/pages/elegoo-centauri-carbon"),
    ],
    materials: stock("pla", "petg", "tpu", "abs", "asa", "pla-cf", "petg-cf"),
  },
  {
    model: {
      id: "creality-k1", manufacturer: "Creality", model: "K1",
      buildX: 220, buildY: 220, buildZ: 250, usableX: 220, usableY: 220, usableZ: 250,
      maxNozzleC: 300, maxBedC: 100, enclosure: "enclosed", filtration: "unconfirmed",
      stockNozzle: "0.4 mm copper alloy", stockNozzleHardened: false,
      limitations: "Creality's own pages disagree about the filter, so owners confirm theirs.",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "220 × 220 × 250 mm", "manufacturer_support", "https://www.creality.com/support/creality-k1-3d-printer"),
      f("filtration", "Activated carbon", "manufacturer_support", "https://www.creality.com/support/creality-k1-3d-printer#filter", { conflicts: true }),
      f("filtration", "Ventilation fan only", "manufacturer_store", "https://store.creality.com/blogs/all/creality-k1-vs-k1-max", { conflicts: true }),
      f("temperatures", "Nozzle 300 °C, bed 100 °C", "manufacturer_store", "https://store.creality.com/blogs/all/k1-vs-k1-max-vs-k1c"),
      f("nozzle", "Copper alloy", "manufacturer_store", "https://store.creality.com/ca/blogs/all/k1-vs-k1-max-vs-k1c"),
      f("materials", "Hyper PLA, PLA, PETG, TPU, ABS", "manufacturer_spec", "https://www.creality.com/compare/compare-k1-flagship-series"),
    ],
    materials: stock("pla", "petg", "tpu", "abs"),
  },
  {
    model: {
      id: "creality-k1c", manufacturer: "Creality", model: "K1C",
      buildX: 220, buildY: 220, buildZ: 250, usableX: 220, usableY: 220, usableZ: 250,
      maxNozzleC: 300, maxBedC: 100, enclosure: "enclosed", filtration: "carbon",
      stockNozzle: "0.4 mm steel-tipped copper", stockNozzleHardened: true,
      limitations: "",
      verifiedOn: CHECKED,
    },
    facts: [
      f("build_volume", "220 × 220 × 250 mm", "manufacturer_spec", "https://www.creality.com/products/k1c-carbon-3d-printer"),
      f("temperatures", "Nozzle ≤ 300 °C, bed ≤ 100 °C", "manufacturer_spec", "https://www.creality.com/products/k1c-carbon-3d-printer#specs", { note: "One store article says 110 °C. The specification says 100 °C." }),
      f("materials", "ABS, PLA, PETG, PET, TPU, PA, ASA, PC, PLA-CF, PA-CF, PET-CF", "manufacturer_spec", "https://www.creality.com/products/k1c-carbon-3d-printer#materials"),
      f("filtration", "Enclosed with activated carbon filter", "manufacturer_support", "https://www.creality.com/support/k1c-carbon-3d-printer"),
    ],
    materials: stock("pla", "petg", "tpu", "abs", "asa", "pla-cf", "pa-cf"),
  },
];
