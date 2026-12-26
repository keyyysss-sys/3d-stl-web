/**
 * Made-up makers and designers for trying the site on your own machine. Every one is marked as a demo,
 * appears only while SHOW_DEMO=true, and has no ratings, because nobody has bought anything from them.
 */
import { eq } from "drizzle-orm";
import type { HobbyId } from "../src/lib/hobbies";
import type { MatId } from "../src/lib/mats";
import { auth } from "../src/server/auth";
import { sliceAhead } from "../src/server/catalogue/prices";
import { closeDb, db, schema } from "../src/server/db";
import { env } from "../src/server/env";
import { searchPlaces } from "../src/server/geo";
import { saveDesignerProfile, saveService, type DesignerProfile } from "../src/server/people/designers";
import { saveMakerProfile, savePrinter, saveShippingRates, type MakerProfile, type PrinterInput } from "../src/server/people/makers";

const host = new URL(env().DATABASE_URL).hostname;
// Everybody can read the password below, and one of these accounts is an administrator.
if (env().NODE_ENV === "production" || env().SHOW_DEMO !== "true" || !["localhost", "127.0.0.1", "db"].includes(host)) {
  console.error("Refusing: demo people belong on a development database only, with SHOW_DEMO=true.");
  process.exit(1);
}
const PASSWORD = process.env.DEMO_PASSWORD || "local-demo-only";
const hash = await (await auth().$context).password.hash(PASSWORD);

async function person(name: string, email: string, role: "member" | "support" | "admin" = "member") {
  const [found] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  const u = found ?? (await db.insert(schema.users).values({ name, email, role, emailVerified: true, isDemo: true }).returning())[0];
  await db.delete(schema.accounts).where(eq(schema.accounts.userId, u.id));
  await db.insert(schema.accounts).values({ userId: u.id, accountId: u.id, providerId: "credential", password: hash });
  return u;
}

const C = {
  black: { name: "Black", hex: "#1c1d1f" }, white: { name: "White", hex: "#f3f1ea" }, grey: { name: "Grey", hex: "#8d9296" }, red: { name: "Red", hex: "#c5281c" }, yellow: { name: "Yellow", hex: "#ffc800" },
  blue: { name: "Blue", hex: "#2f5fd0" }, green: { name: "Green", hex: "#2f7a4d" }, terracotta: { name: "Terracotta", hex: "#c4552d" }, natural: { name: "Natural", hex: "#e4ddcb" }, orange: { name: "Orange", hex: "#ee7623" }, olive: { name: "Olive", hex: "#6d6b3a" },
};
const mat = (materialId: string, perKg: number, ...colours: { name: string; hex: string }[]) => ({ materialId, pricePerKgCents: perKg * 100, colours, inStock: true });
type Printer = Omit<PrinterInput, "limitations" | "nozzleHardened" | "hasEnclosure" | "hasFiltration" | "minimumJobCents"> & Partial<PrinterInput>;
type Maker = { name: string; login: string; into: HobbyId[]; mat: MatId; owner: string; place: string; street: string; profile?: Partial<MakerProfile>; bio: string; post: [number, number, number]; printers: Printer[] };

const MAKERS: Maker[] = [
  { name: "Dana", login: "maker", into: ["gardening", "bikes", "fixing"], mat: "green", owner: "Dana Whitlock", place: "Brunswick VIC", street: "1 Example Street", post: [980, 2, 4], bio: "I grow veggies and fix up old bikes, so most of what I print holds something up or clips something on. Two printers in a ventilated garage. Collect after 5 pm on weekdays, or I will post it.",
    profile: { offersCollection: true, collectionNotes: "Side gate, after 5 pm on weekdays. Message when you are ten minutes away.", dailyPrintHours: 16, maxOpenJobs: 6 },
    printers: [{ modelId: "bambu-p1s", nickname: "Left bench", hasEnclosure: true, hasFiltration: true, hourlyRateCents: 380, setupFeeCents: 450, materials: [mat("pla", 42, C.black, C.white, C.yellow, C.terracotta, C.blue), mat("petg", 46, C.black, C.white, C.terracotta, C.yellow), mat("asa", 58, C.black, C.white, C.grey), mat("tpu", 70, C.black)] },
      { modelId: "prusa-mk4s", nickname: "Right bench", hourlyRateCents: 340, setupFeeCents: 450, materials: [mat("pla", 42, C.black, C.white, C.red), mat("petg", 46, C.black, C.orange), mat("tpu", 70, C.black, C.grey)] }] },
  { name: "Priya", login: "maker2", into: ["games", "cameras", "electronics"], mat: "pink", owner: "Priya Raman", place: "Marrickville NSW", street: "2 Example Street", post: [1090, 2, 5], bio: "I bought a printer for one lens cap and never stopped. Fine detail is my favourite kind of job. I check the first layer of every one myself and send you a photo before I post it.",
    profile: { offersCollection: true, collectionNotes: "Front desk, 9 am to 4 pm.", dailyPrintHours: 20, maxOpenJobs: 8, handlingDays: 1 },
    printers: [{ modelId: "bambu-x1-carbon", nickname: "Carbon", hasEnclosure: true, hasFiltration: true, nozzleHardened: true, hourlyRateCents: 460, setupFeeCents: 500, materials: [mat("pla", 45, C.black, C.white, C.grey, C.red, C.green), mat("petg", 49, C.black, C.white, C.natural), mat("pa-cf", 145, C.black), mat("petg-cf", 88, C.black), mat("asa", 62, C.black, C.white)] }] },
  { name: "Marcus", login: "maker3", into: ["games", "costumes"], mat: "rust", owner: "Marcus Oyelaran", place: "Prospect SA", street: "3 Example Street", post: [1050, 2, 5], bio: "Dungeon tiles on weeknights, helmets before every convention. I print three evenings a week and most weekends, in PLA and PETG.", profile: { workdays: [1, 3, 5, 6], dailyPrintHours: 12 },
    printers: [{ modelId: "prusa-mk4s", nickname: "MK4S", hourlyRateCents: 320, setupFeeCents: 400, materials: [mat("pla", 40, C.black, C.white, C.yellow, C.green), mat("petg", 44, C.black, C.natural)] }] },
  { name: "Jo", login: "maker4", into: ["woodwork", "music"], mat: "blue", owner: "Jo Castellano", place: "West End QLD", street: "4 Example Street", post: [1120, 2, 5], bio: "My printer sits beside a table saw, so jigs, knobs and drill guides are familiar ground. I also keep half the band’s pedals alive.", profile: { offersCollection: true, collectionNotes: "Roller door on the lane, 8 am to 3 pm." },
    printers: [{ modelId: "elegoo-centauri-carbon", nickname: "Centauri", hasEnclosure: true, nozzleHardened: true, hourlyRateCents: 300, setupFeeCents: 500, materials: [mat("pla", 39, C.black, C.white, C.orange), mat("petg", 45, C.black, C.yellow), mat("tpu", 68, C.black)] }] },
  { name: "Lachlan", login: "maker5", into: ["boats", "gardening", "camping"], mat: "teal", owner: "Lachlan Teo", place: "Fremantle WA", street: "5 Example Street", post: [1240, 3, 7], bio: "Hose clips, rod holders and planters, mostly. I live by the harbour, test things in salt water, and am happy to post anywhere.",
    printers: [{ modelId: "anycubic-kobra-3", nickname: "Kobra", hourlyRateCents: 280, setupFeeCents: 450, materials: [mat("pla", 38, C.black, C.white, C.terracotta, C.blue), mat("petg", 43, C.black, C.white)] }] },
  { name: "Aila", login: "maker6", into: ["fixing", "cars", "camping"], mat: "black", owner: "Aila Bergstrom", place: "Moonah TAS", street: "6 Example Street", post: [1150, 3, 7], bio: "I cannot throw anything out. One fast enclosed printer, run mostly for the little plastic part that broke.",
    printers: [{ modelId: "creality-k1c", nickname: "K1C", hasEnclosure: true, hasFiltration: true, nozzleHardened: true, hourlyRateCents: 330, setupFeeCents: 400, materials: [mat("pla", 41, C.black, C.white, C.grey), mat("petg", 46, C.black), mat("asa", 60, C.black)] }] },
  { name: "Tomasz", login: "maker7", into: ["electronics", "space"], mat: "green", owner: "Tomasz Wren", place: "Dickson ACT", street: "7 Example Street", post: [990, 1, 4], bio: "Keyboards, cases and a shelf full of rovers. Small quick jobs suit me, and I post the next day when my queue is short.", profile: { handlingDays: 1, cutoffHour: 15 },
    printers: [{ modelId: "creality-k1", nickname: "K1", hasEnclosure: true, hourlyRateCents: 310, setupFeeCents: 450, materials: [mat("pla", 40, C.black, C.white, C.red, C.olive), mat("petg", 45, C.black, C.white)] }] },
];

for (const m of MAKERS) {
  const u = await person(m.owner, `${m.login}@fettle.test`);
  const [p] = await searchPlaces(m.place, 1);
  const maker = await saveMakerProfile(u.id, { displayName: m.name, into: m.into, mat: m.mat, bio: m.bio, addressLine1: m.street, suburb: p.suburb, state: p.state, postcode: p.postcode, dailyPrintHours: 14, maxOpenJobs: 5, handlingDays: 1, cutoffHour: 13, workdays: [1, 2, 3, 4, 5], offersShipping: true, offersCollection: false, collectionNotes: "", abn: null, gstRegistered: false, ...m.profile });
  await saveShippingRates(u.id, [
    { label: "Tracked parcel", priceCents: m.post[0], maxGrams: 1000, maxLongestMm: 400, transitDaysMin: m.post[1], transitDaysMax: m.post[2], sameStateOnly: false },
    { label: "Tracked parcel, larger", priceCents: m.post[0] + 520, maxGrams: 5000, maxLongestMm: 700, transitDaysMin: m.post[1], transitDaysMax: m.post[2], sameStateOnly: false },
    { label: "Express post", priceCents: m.post[0] + 480, maxGrams: 1000, maxLongestMm: 400, transitDaysMin: 1, transitDaysMax: 2, sameStateOnly: false },
  ]);
  const have = await db.select().from(schema.printers).where(eq(schema.printers.makerId, maker.id));
  for (const x of m.printers) await savePrinter(u.id, have.find((h) => h.nickname === x.nickname)?.id ?? null, { limitations: "", nozzleHardened: false, hasEnclosure: false, hasFiltration: false, minimumJobCents: 800, ...x });
  await db.update(schema.printers).set({ verification: "verified" }).where(eq(schema.printers.makerId, maker.id));
  await db.update(schema.makers).set({ status: "active", isDemo: true }).where(eq(schema.makers.id, maker.id));
  await db.insert(schema.payoutAccounts).values({ userId: u.id, provider: "simulated", providerAccountId: `sim_account_${m.login}`, transfersActive: true, payoutsActive: true }).onConflictDoNothing();
}

type Shot = [title: string, image: string, description: string];
type Demo = { login: string; person: string; place: string; profile: Omit<DesignerProfile, "suburb" | "state" | "postcode" | "links" | "company" | "study"> & { company?: string }; /** Course. The school is made up. */ course?: string; services: [string, string, "fixed" | "hourly", number, number][]; work: Shot[] };
const DESIGNERS: Demo[] = [
  { login: "designer", person: "Noor Haddad", place: "Collingwood VIC", profile: { displayName: "Noor Haddad", into: ["fixing", "bikes"], mat: "blue", headline: "Replacement parts for things nobody makes any more", bio: "Third year of mechanical engineering, and the person my street brings broken things to. Send me the piece, or photos with a ruler beside it. I rebuild it in CAD, thicken whatever failed, and send a test print file before the final one.", yearsExperience: 2, software: ["Fusion", "FreeCAD"], hourlyRateCents: 4500, minimumProjectCents: 6000, availability: "now", specialisationIds: ["replacement", "reverse", "print-prep"] },
    course: "Mechanical engineering", services: [["Copy a small broken part", "One part up to the size of your hand, from photos and dimensions.", "fixed", 90, 5], ["Measure and rebuild from the original", "Post me the part and I return it with the files.", "fixed", 160, 9]], work: [["24-tooth spur gear", "spur-gear-24", "Rebuilt from tooth count and outside diameter."], ["Control knob, D-shaft", "control-knob-6mm", "For a 6 mm shaft with a flat."], ["Pipe clip", "pipe-clip-25", "Holds 25 mm pipe outdoors."]] },
  { login: "designer2", person: "Eli Marchetti", place: "Newtown NSW", profile: { displayName: "Marchetti Mechanical", into: ["cars", "cameras"], mat: "black", company: "Marchetti Mechanical", headline: "Brackets, mounts and moving parts that have to hold", bio: "Mechanical engineer. I work out the load first and draw second, and you get a dimensioned drawing with every part.", yearsExperience: 14, software: ["SolidWorks", "Onshape"], hourlyRateCents: 13500, minimumProjectCents: 25000, availability: "two_weeks", specialisationIds: ["mechanical", "drawings", "cad", "prototyping"] },
    services: [["Bracket or mount from a sketch", "Includes a load check and one test fit.", "fixed", 280, 7], ["Mechanical design by the hour", "For assemblies and anything that moves.", "hourly", 135, 14]], work: [["Shelf bracket", "shelf-bracket", "Web and gusset sized for a loaded shelf."], ["Star knob", "star-knob-m8", "Takes a standard M8 hex bolt."], ["Hex key stand", "hex-key-stand", "Sized for a metric set."]] },
  { login: "designer3", person: "Sunny Achterberg", place: "Leederville WA", profile: { displayName: "Sunny Achterberg", into: ["craft", "gardening"], mat: "pink", headline: "Things for the home, drawn to be printed", bio: "I am studying industrial design and print most of my class projects at home. I like objects that come out in one piece, need no supports and look right on a shelf.", yearsExperience: 1, software: ["Rhino", "Blender"], hourlyRateCents: 4000, minimumProjectCents: 8000, availability: "now", specialisationIds: ["product", "custom", "cad"] },
    course: "Industrial design", services: [["One household object", "From a conversation to a print-ready file, with two rounds of changes.", "fixed", 180, 10]], work: [["Fluted planter", "fluted-planter", "The flutes stiffen a thin wall."], ["Twisted pen pot", "twist-pen-pot", "Prints with no supports."], ["Key tray", "key-tray", "For a hallway shelf."]] },
  { login: "designer4", person: "Harriet Quon", place: "Battery Point TAS", profile: { displayName: "Harriet Quon", into: ["models", "houses"], mat: "green", headline: "Model railways, small buildings and old house details", bio: "I draft houses during the week and build model railways at the weekend. Site models, station buildings and replacement mouldings for old houses.", yearsExperience: 11, software: ["SketchUp", "Rhino"], hourlyRateCents: 7000, minimumProjectCents: 12000, availability: "booked", specialisationIds: ["architecture", "drawings", "custom"] },
    services: [["Massing model from drawings", "A printable site or building model at the scale you choose.", "fixed", 260, 12]], work: [["Marble maze", "marble-maze", "Walls to a tight tolerance across a full plate."], ["Parts bin", "parts-bin", "Stacks without tipping."]] },
];
for (const d of DESIGNERS) {
  const u = await person(d.person, `${d.login}@fettle.test`);
  const [p] = await searchPlaces(d.place, 1);
  const row = await saveDesignerProfile(u.id, { company: null, links: [], ...d.profile, suburb: p.suburb, state: p.state, postcode: p.postcode });
  // Written straight to the row, so no message ever goes to a school address.
  await db.update(schema.designers).set({ status: "active", isDemo: true, ...(d.course && { course: d.course, school: "Demo College", schoolEmail: `${d.login}@example.edu.au`, schoolConfirmedAt: new Date() }) }).where(eq(schema.designers.id, row.id));
  await db.delete(schema.portfolioItems).where(eq(schema.portfolioItems.designerId, row.id));
  await db.insert(schema.portfolioItems).values(d.work.map(([title, image, description], position) => ({ designerId: row.id, title, description, imagePath: `/renders/${image}.webp`, position })));
  await db.delete(schema.designerServices).where(eq(schema.designerServices.designerId, row.id));
  for (const [title, description, pricing, dollars, deliveryDays] of d.services) await saveService(u.id, null, { title, description, pricing, priceCents: dollars * 100, deliveryDays });
  await db.insert(schema.payoutAccounts).values({ userId: u.id, provider: "simulated", providerAccountId: `sim_account_${d.login}`, transfersActive: true, payoutsActive: true }).onConflictDoNothing();
}
await person("Demo customer", "customer@fettle.test");
await person("Demo admin", "admin@fettle.test", "admin");
await person("Demo support", "support@fettle.test", "support");

const queued = await sliceAhead(500);
console.log(`Demo: ${MAKERS.length} makers, ${DESIGNERS.length} designers and three other accounts. ${queued} slicer runs queued or already waiting.`);
console.log(`Sign in with maker@, maker2@, designer@, customer@, admin@ or support@fettle.test. Password: ${PASSWORD}`);
await closeDb();
