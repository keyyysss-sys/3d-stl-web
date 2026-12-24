import type { schema } from "../../src/server/db";

/**
 * Heat figures are the softening temperatures in the OrcaSlicer 2.5.4 filament profiles we price with. Printers differ,
 * so each is the lowest of them. Left empty where the slicer uses the field for something else.
 */
export const MATERIALS: (typeof schema.materials.$inferInsert)[] = [
  { id: "pla", position: 1, name: "PLA", heatC: 45, goodFor: "Most indoor things. Stiff, crisp detail, widest choice of colour.", watchOut: "Goes soft in a hot car or on a sunny windowsill." },
  { id: "petg", position: 2, name: "PETG", heatC: 70, goodFor: "Brackets, clips and anything that gets knocked, wet or warm.", watchOut: "Slightly glossier, with a little less fine detail than PLA." },
  { id: "tpu", position: 3, name: "TPU, flexible", heatC: null, flexible: true, goodFor: "Bumpers, feet, seals and grips. It bends and springs back.", watchOut: "Not for parts that need to hold their shape under load." },
  { id: "asa", position: 4, name: "ASA", heatC: 100, outdoors: true, needsEnclosure: true, needsFiltration: true, goodFor: "Outdoor parts that sit in full sun for years.", watchOut: "Needs an enclosed, ventilated printer, so fewer makers offer it." },
  { id: "abs", position: 5, name: "ABS", heatC: 100, needsEnclosure: true, needsFiltration: true, goodFor: "Tough parts near heat, and matching old moulded plastic.", watchOut: "Fades in sunlight. Needs an enclosed, ventilated printer." },
  { id: "pc", position: 6, name: "Polycarbonate", heatC: 120, goodFor: "Strong parts that have to survive heat.", watchOut: "Harder to print well, so expect a longer wait." },
  { id: "pla-cf", position: 7, name: "PLA with carbon fibre", heatC: 45, needsHardenedNozzle: true, goodFor: "A stiff part with a matt finish that hides layer lines.", watchOut: "Brittle. It softens at the same heat as ordinary PLA." },
  { id: "petg-cf", position: 8, name: "PETG with carbon fibre", heatC: 70, needsHardenedNozzle: true, goodFor: "Stiffer brackets and jigs with a matt finish.", watchOut: "Dark colours only." },
  { id: "pa-cf", position: 9, name: "Nylon with carbon fibre", heatC: null, needsEnclosure: true, needsHardenedNozzle: true, goodFor: "Hard-working mechanical parts such as gears and mounts.", watchOut: "The most expensive option here, and it takes up moisture." },
];

export const CATEGORIES: (typeof schema.categories.$inferInsert)[] = [
  { id: "home", position: 1, name: "Around the house", blurb: "Hooks, holders and small fixes" },
  { id: "kitchen", position: 2, name: "Kitchen and laundry", blurb: "Tidy drawers, clips and stands" },
  { id: "desk", position: 3, name: "Desk and cables", blurb: "Stands, trays and cable control" },
  { id: "workshop", position: 4, name: "Workshop", blurb: "Jigs, organisers and handles" },
  { id: "garden", position: 5, name: "Garden and outdoors", blurb: "Pots, labels and things that live outside" },
  { id: "parts", position: 6, name: "Replacement parts", blurb: "Knobs, feet, spacers and gears" },
  { id: "play", position: 7, name: "Games and toys", blurb: "Table games and fidgets" },
  { id: "learn", position: 8, name: "Space and science", blurb: "Models for classrooms and shelves" },
];

export const SPECIALISATIONS: (typeof schema.specialisations.$inferInsert)[] = [
  { id: "replacement", position: 1, name: "Replacement components", blurb: "Copy or improve a part you can no longer buy" },
  { id: "cad", position: 2, name: "CAD design", blurb: "Turn a sketch and dimensions into an accurate model" },
  { id: "product", position: 3, name: "Product design", blurb: "Take an idea to something people can hold" },
  { id: "mechanical", position: 4, name: "Mechanical engineering", blurb: "Parts that move, carry load or have to fit" },
  { id: "reverse", position: 5, name: "Reverse engineering", blurb: "Measure or scan an object and rebuild it" },
  { id: "prototyping", position: 6, name: "Prototyping", blurb: "Quick versions to test before committing" },
  { id: "print-prep", position: 7, name: "3D printing preparation", blurb: "Repair, split and tune a file so it prints well" },
  { id: "drawings", position: 8, name: "Engineering drawings", blurb: "Dimensioned drawings a workshop can build from" },
  { id: "architecture", position: 9, name: "Architecture", blurb: "Scale models and building details" },
  { id: "custom", position: 10, name: "Custom modelling", blurb: "Figures, gifts and one-off shapes" },
];

export const LICENCES: (typeof schema.licences.$inferInsert)[] = [
  { id: "original", name: "Marketplace original", url: "/licences#original", allowsPaidPrinting: true, requiresAttribution: false, allowsChanges: true, summary: "Drawn for this marketplace. Order as many as you like." },
  { id: "authorised", name: "Print authorised by creator", url: "/licences#authorised", allowsPaidPrinting: true, requiresAttribution: true, allowsChanges: false, summary: "The creator uploaded this and agreed to it being printed here for payment." },
  { id: "cc0", name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/", allowsPaidPrinting: true, requiresAttribution: false, allowsChanges: true, summary: "No rights reserved." },
  { id: "cc-by", name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/", allowsPaidPrinting: true, requiresAttribution: true, allowsChanges: true, summary: "Free to print and sell with credit to the creator." },
  { id: "cc-by-sa", name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/", allowsPaidPrinting: true, requiresAttribution: true, allowsChanges: true, summary: "Free to print and sell with credit. Changed versions keep this licence." },
  { id: "cc-by-nd", name: "CC BY-ND 4.0", url: "https://creativecommons.org/licenses/by-nd/4.0/", allowsPaidPrinting: true, requiresAttribution: true, allowsChanges: false, summary: "Free to print and sell unchanged, with credit." },
  { id: "cc-by-nc", name: "CC BY-NC 4.0", url: "https://creativecommons.org/licenses/by-nc/4.0/", allowsPaidPrinting: false, requiresAttribution: true, allowsChanges: true, summary: "Not for commercial use, so we do not sell prints of it." },
  { id: "cc-by-nc-sa", name: "CC BY-NC-SA 4.0", url: "https://creativecommons.org/licenses/by-nc-sa/4.0/", allowsPaidPrinting: false, requiresAttribution: true, allowsChanges: true, summary: "Not for commercial use, so we do not sell prints of it." },
  { id: "cc-by-nc-nd", name: "CC BY-NC-ND 4.0", url: "https://creativecommons.org/licenses/by-nc-nd/4.0/", allowsPaidPrinting: false, requiresAttribution: true, allowsChanges: false, summary: "Not for commercial use, so we do not sell prints of it." },
  { id: "nasa", name: "NASA media guidelines", url: "https://www.nasa.gov/nasa-brand-center/images-and-media/", allowsPaidPrinting: true, requiresAttribution: true, allowsChanges: true, summary: "NASA content is generally not copyrighted in the United States. NASA does not endorse this marketplace or its makers." },
];

export const SOURCES: (typeof schema.designSources.$inferInsert)[] = [
  { id: "originals", name: "Marketplace originals", kind: "first_party", homepage: "/designs", enabled: true, permission: "We drew these ourselves, so you can order as many as you like." },
  { id: "creators", name: "Creator uploads", kind: "creator", homepage: "/sell-designs", enabled: true, permission: "The person who drew the design uploads it and chooses its licence. We check each one before it appears." },
  { id: "nasa", name: "NASA 3D Resources", kind: "git", homepage: "https://github.com/nasa/NASA-3D-Resources", termsUrl: "https://www.nasa.gov/nasa-brand-center/images-and-media/", enabled: true, syncEveryHours: 24, permission: "NASA’s own models, from its public collection. NASA material is generally free of copyright in the United States, and NASA does not say how that applies elsewhere. We leave out its logos, and it does not endorse us." },
  { id: "thingiverse", name: "Thingiverse", kind: "link_only", homepage: "https://www.thingiverse.com", termsUrl: "https://www.thingiverse.com/legal/api", enabled: false, permission: "Its rules do not let us copy other people’s designs or sell prints of them. If you published something on Thingiverse, you can list it here yourself and link back to it." },
  { id: "makerworld", name: "MakerWorld and Bambu Handy", kind: "link_only", homepage: "https://makerworld.com", termsUrl: "https://makerworld.com/en/user-agreement", enabled: false, permission: "Its rules do not allow automated copying or links to single designs, and we found no public way to connect to it. You can download a file you have the right to print and upload it here." },
];
