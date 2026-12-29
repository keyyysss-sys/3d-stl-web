import type { HobbyId } from "../../src/lib/hobbies";
import { all, box, chamfered, circle, curve, gear, merge, numerals, poly, rod, roundRect, screw, stroke, TAU, up, wave, w, type Manifold, type P } from "./shapes";

const { Manifold: M, CrossSection: C } = w;

export type Original = {
  slug: string; title: string; categoryId: string; /** The hobbies it is for. Left out when it is for anybody. */ into?: HobbyId[]; summary: string; description: string;
  materialId: "pla" | "petg" | "tpu" | "asa"; strength: "display" | "everyday" | "strong";
  /** Filament colour in the render, and the lighter field behind it. */
  filament: string; field: string; featured?: number; keywords: string;
  build: () => Manifold;
};

/** Laid on its side, so the layers run along the shape and it does not snap. */
const side = (c: Parameters<typeof up>[0], h: number) => up(c, h);

export const ORIGINALS: Original[] = [
  {
    slug: "star-knob-m8", title: "Star knob for an M8 bolt", categoryId: "workshop", into: ["woodwork", "bikes", "fixing"], materialId: "petg", strength: "strong", filament: "#ffc800", field: "#ffe27a", featured: 1,
    summary: "Six lobes, 54 mm across. Press in a standard M8 hex bolt and tighten by hand.",
    description: "Turns an ordinary M8 bolt into a hand screw for a jig, a saw fence, a bike rack or a clamp. The hex pocket is 13.2 mm across the flats and 5.7 mm deep, which is a tight fit for a zinc-plated bolt head.\n\nThe six lobes are wide enough to grip with gloves on. It prints flat with no supports.",
    keywords: "handle clamp jig bolt screw hand tighten knob replacement bike rack fence",
    build: () => {
      const lobes = merge(circle(17), ...Array.from({ length: 6 }, (_, i) => circle(8.2, 72).translate([18.6 * Math.cos((i * TAU) / 6), 18.6 * Math.sin((i * TAU) / 6)]))).offset(4, "Round", 2, 64).offset(-4, "Round", 2, 64);
      const body = all(chamfered(lobes, 20, 2.4), rod(12.5, 28, 12.5, 96));
      return body.subtract(rod(4.25, 60).translate([0, 0, -10])).subtract(rod(13.2 / 2 / Math.cos(Math.PI / 6), 6, undefined, 6).translate([0, 0, -0.01])).subtract(rod(8.2, 0.8, 7.3, 6).translate([0, 0, -0.01]));
    },
  },
  {
    slug: "fluted-planter", title: "Fluted planter with drip tray", categoryId: "garden", into: ["gardening"], materialId: "petg", strength: "everyday", filament: "#c4552d", field: "#e9a184", featured: 2,
    summary: "A pot 119 mm across with drainage holes, and a matching tray to catch the water.",
    description: "96 mm tall, and wide enough to repot anything from a 100 mm nursery pot. Five holes in the base let water out into the tray, which has raised ridges to keep the roots out of it.\n\nThe flutes are not only for looks. They stiffen a thin wall, so the pot uses less plastic than a plain one the same size.",
    keywords: "pot plant planter garden drip tray saucer drainage indoor herb succulent",
    build: () => {
      const n = 24, flute = (r: number) => wave((t) => r - 2.6 * Math.abs(Math.sin((n * t) / 2)) ** 1.4, 960);
      const top = 1.28, h = 96, outer = flute(46.5);
      const inner = up(circle(41.2, 160), h, { top: 1.3 }).translate([0, 0, 2.8]);
      let pot = up(outer, h, { top }).subtract(inner);
      for (let i = 0; i < 5; i++) pot = pot.subtract(rod(3.6, 9).translate([24 * Math.cos((i * TAU) / 5), 24 * Math.sin((i * TAU) / 5), -1]));
      const tray = up(flute(53), 14, { top: 1.09 }).subtract(up(circle(48.4, 160), 14, { top: 1.09 }).translate([0, 0, 2.4]));
      const ribs = all(...Array.from({ length: 6 }, (_, i) => box(30, 2.4, 2.4).translate([14, -1.2, 2.3]).rotate([0, 0, i * 60])));
      // Corner to corner, so both parts fit the smallest bed we support in one go.
      return all(pot, all(tray, ribs).translate([84.6, 84.6, 0]));
    },
  },
  {
    slug: "phone-stand", title: "One-piece phone stand", categoryId: "desk", materialId: "pla", strength: "everyday", filament: "#2f5fd0", field: "#9db7f0", featured: 3,
    summary: "Holds a phone at 66 degrees, upright or sideways, with a gap for the charger.",
    description: "One loop of plastic with nothing to assemble. The ledge is 14 mm deep, which takes most phones in a slim case, and a 15 by 11 mm window lets a charging plug pass through from below.\n\nIt prints on its side, so the layers follow the loop. That is the stronger way round.",
    keywords: "phone mobile holder dock charger desk stand tablet",
    build: () => {
      const a = (66 * Math.PI) / 180, u: P = [Math.cos(a), Math.sin(a)], n: P = [-u[1], u[0]], g: P = [24, 2.2];
      const on = (k: number, m = 0): P => [g[0] + u[0] * k + n[0] * m, g[1] + u[1] * k + n[1] * m];
      const loop = stroke([g, [86, 2.2], on(104)], 4, true);
      const profile = merge(loop, stroke([on(22), on(22, 16.5), on(33, 16.5)], 4)).offset(3, "Round", 2, 48).offset(-3, "Round", 2, 48);
      // A window in the ledge that stops short of the lip. Cutting the lip as well would leave its end hanging in mid-air while it prints.
      const slot = up(poly([on(17, 2.9), on(27, 2.9), on(27, 14), on(17, 14)]), 15).translate([0, 0, 21.5]);
      return side(profile, 58).subtract(slot);
    },
  },
  {
    slug: "control-knob-6mm", title: "Control knob, 6 mm D-shaft", categoryId: "parts", into: ["music", "electronics", "fixing"], materialId: "petg", strength: "strong", filament: "#1f2023", field: "#a9adb3", featured: 4,
    summary: "A 32 mm grip on a 36 mm skirt, for amplifiers, fans and other things with a half-moon shaft.",
    description: "Fits the common 6 mm shaft with one flat side, 4.6 mm across the flat. The skirt is hollow so it sits close to the panel, and the groove on top points the same way as the flat.\n\nNot for a stove or a heater, because this plastic goes soft when it gets hot.\n\nMeasure your shaft before ordering. If yours is a different size, ask a designer to change the bore. It is a quick job.",
    keywords: "knob dial oven stove heater amplifier replacement appliance shaft potentiometer",
    build: () => {
      const n = 36, grip = wave((t) => 15.6 + 0.55 * Math.cos(n * t), 1080);
      const body = all(chamfered(circle(18, 128), 4, 0.8), chamfered(grip, 19, 1.8));
      const bore = circle(3.08, 64).intersect(C.square([10, 10], true).translate([0, -5 + 1.56]));
      return body.subtract(up(bore, 14).translate([0, 0, -1])).subtract(up(circle(13.4, 96).subtract(circle(5.6, 64)), 6).translate([0, 0, -1])).subtract(up(stroke([[0, 6], [0, 22]], 1.9), 3).translate([0, 0, 17.8]));
    },
  },
  {
    slug: "key-tray", title: "Scalloped key tray", categoryId: "home", materialId: "pla", strength: "everyday", filament: "#2d7a5b", field: "#9fcdb8", featured: 5,
    summary: "A 150 mm dish for keys, coins and whatever else is in your pockets.",
    description: "Sits by the front door and stops things sliding off the bench. The curved floor brings small things to the middle, where they are easy to pick up.\n\nThe scalloped rim leans outwards at a gentle angle, so it prints cleanly without supports.",
    keywords: "bowl dish tray keys coins jewellery hallway catch all entry",
    build: () => {
      const rim = (r: number) => wave((t) => r + 2.6 * Math.cos(16 * t), 960), h = 27;
      const outer = up(rim(57), h, { top: 1.27 });
      const inner = up(rim(54.4), h, { top: 1.285 }).translate([0, 0, 6]);
      const dish = M.sphere(260, 256).translate([0, 0, 262.4]).intersect(rod(56, 7.5).translate([0, 0, 0]));
      return outer.subtract(inner).subtract(dish);
    },
  },
  {
    slug: "spur-gear-24", title: "Spur gear, 24 teeth", categoryId: "parts", into: ["fixing", "rc"], materialId: "petg", strength: "strong", filament: "#d8432f", field: "#f2a497", featured: 6,
    summary: "Module 2, 12 mm wide, 8 mm bore with a grub-screw hub. 52 mm across the tips.",
    description: "A standard module 2 gear with a 20 degree pressure angle, so it meshes with any other module 2 gear whether that one is metal or plastic. The centre distance to a mating gear is the two tooth counts added together, in millimetres.\n\nSix holes save weight and time. If your broken gear has a different tooth count or bore, send it to a designer with a photo and a ruler in shot.",
    keywords: "gear cog teeth replacement washing machine motor drive module 2 mechanical",
    build: () => {
      let g = up(gear(2, 24), 12);
      for (let i = 0; i < 6; i++) g = g.subtract(rod(4.2, 20).translate([14.2 * Math.cos((i * TAU) / 6), 14.2 * Math.sin((i * TAU) / 6), -4]));
      const hub = chamfered(circle(8.6, 96), 20, 0.8, 0);
      return all(g, hub).subtract(rod(4.05, 40).translate([0, 0, -5])).subtract(rod(1.35, 12, undefined, 32).rotate([0, 90, 0]).translate([0, 0, 16]));
    },
  },
  {
    slug: "twist-pen-pot", title: "Twisted pen pot", categoryId: "desk", into: ["craft"], materialId: "pla", strength: "everyday", filament: "#e8a33d", field: "#f6d6a0", featured: 7,
    summary: "Ten facets turning through a fifth of a circle. Holds about twenty pens.",
    description: "Straight-sided on the inside, twisted on the outside. The facets catch the light as you walk past and hide layer lines better than a plain cylinder.\n\n84 mm across and 102 mm tall, with a thick base to keep it steady.",
    keywords: "pencil pen pot holder cup desk tidy scissors brush",
    build: () => {
      const ten = poly(Array.from({ length: 10 }, (_, i) => { const t = (i * TAU) / 10, r = i % 2 ? 42 : 38.4; return [r * Math.cos(t), r * Math.sin(t)] as P; })).offset(-0.6, "Round", 2, 24).offset(0.6, "Round", 2, 24);
      return up(ten, 102, { twist: 72, steps: 102 }).subtract(rod(35, 110, 35, 160).translate([0, 0, 4]));
    },
  },
  {
    slug: "coat-hook", title: "Heavy coat hook", categoryId: "home", materialId: "petg", strength: "strong", filament: "#f0ede6", field: "#cfc9bd",
    summary: "Two screws, one deep hook. For winter coats, helmets and school bags.",
    description: "The hook is printed lying down, so every layer runs from the wall out to the tip. That is the strong way round. Fix it to a stud or use wall plugs, with two countersunk screws up to 4.5 mm.\n\nWe have not load-tested it, so start with something that may fall. 92 mm tall, and reaches 56 mm out from the wall.",
    keywords: "hook hanger coat bag helmet wall mount hallway school",
    build: () => {
      const plate = poly([[0, 0], [6.5, 0], [6.5, 92], [0, 92]]).offset(-1.5, "Round", 2, 32).offset(1.5, "Round", 2, 32);
      const arm = C.union(curve([[3, 38], [12, 24], [24, 14], [38, 14], [47, 23], [49, 36]], 16).map(([x, y], i, a) => circle(5.6 - 1.5 * (i / a.length), 40).translate([x, y])).flatMap((c, i, a) => (i ? [C.hull([a[i - 1], c])] : [])));
      const profile = merge(plate, arm, stroke([[4, 56], [15, 24]], 5)).offset(5, "Round", 2, 48).offset(-5, "Round", 2, 48);
      const hole = (y: number) => screw(0, 0, 6.5).rotate([0, 90, 0]).translate([0, y, 11]);
      return side(profile, 22).subtract(all(hole(82), hole(9)));
    },
  },
  {
    slug: "cable-comb", title: "Five-slot cable comb", categoryId: "desk", into: ["electronics"], materialId: "petg", strength: "everyday", filament: "#4a4f57", field: "#b9bdc4",
    summary: "Screws under the edge of a desk, so that chargers do not fall behind it.",
    description: "Each slot has a narrow mouth and a wider seat, so that a cable clicks in. Seats are 7 mm, right for phone, laptop and monitor cables.\n\nTwo countersunk holes take 4 mm screws. Double-sided tape works on glass and metal desks.",
    keywords: "cable tidy organiser charger cord desk management clip wire",
    build: () => {
      const slot = (x: number) => merge(circle(3.6, 48).translate([x, -2]), poly([[x - 2.3, -2], [x + 2.3, -2], [x + 2.6, -9], [x + 4.6, -14], [x - 4.6, -14], [x - 2.6, -9]]));
      const body = roundRect(108, 26, 6).subtract(merge(...[-40, -20, 0, 20, 40].map(slot)));
      return chamfered(body.offset(-0.7, "Round", 2, 32).offset(0.7, "Round", 2, 32), 13, 1.6).subtract(all(screw(-30, 7.5, 13), screw(30, 7.5, 13)));
    },
  },
  {
    slug: "hex-key-stand", title: "Hex key stand", categoryId: "workshop", into: ["bikes", "woodwork"], materialId: "pla", strength: "everyday", filament: "#c9382b", field: "#eda59d",
    summary: "Nine keys from 1.5 to 10 mm, in order, with the size next to each hole.",
    description: "Holds a full metric set the right way up, so you can see which one is missing. The top is stepped in two rows to keep the long keys behind the short ones.\n\nHoles are 0.3 mm over size. There is room underneath for a rubber foot in each corner.",
    keywords: "allen key hex wrench holder rack organiser tool garage bench",
    build: () => {
      const base = all(chamfered(roundRect(128, 25, 5), 26, 1.4).translate([0, -11.5, 0]), chamfered(roundRect(128, 27, 5), 42, 1.4).translate([0, 11.5, 0]));
      const front = [1.5, 2, 2.5, 3, 4], back = [5, 6, 8, 10];
      let m = base;
      const hex = (af: number) => rod((af + 0.3) / 2 / Math.cos(Math.PI / 6), 60, undefined, 6);
      front.forEach((s, i) => { m = m.subtract(hex(s).translate([-48 + i * 24, -9, 6])).subtract(up(numerals(String(s), 5, 0.9), 2).rotate([90, 0, 0]).translate([-48 + i * 24, -22, 13])); });
      back.forEach((s, i) => { m = m.subtract(hex(s).translate([-45 + i * 30, 13, 6])).subtract(up(numerals(String(s), 5, 0.9), 2).rotate([90, 0, 0]).translate([-45 + i * 30, 0, 34])); });
      return m;
    },
  },
  {
    slug: "soap-rest", title: "Slatted soap rest", categoryId: "kitchen", materialId: "petg", strength: "everyday", filament: "#7fb8c4", field: "#cfe4e8",
    summary: "Eleven thin ribs hold the bar up so it dries between uses.",
    description: "Water runs straight through to the sink and air gets underneath, so the bar can dry. The ribs dip in the middle to keep it from sliding off.\n\nEvery rib starts on the print bed, which makes it quick to print and easy to rinse. 105 by 78 mm.",
    keywords: "soap dish bathroom laundry sink drain sponge kitchen",
    build: () => {
      const n = 11, pitch = 10.2;
      const ribs = Array.from({ length: n }, (_, i) => { const x = (i - (n - 1) / 2) * pitch, half = 39 * Math.sqrt(1 - (x / 66) ** 2); return up(stroke([[x, -half + 1.6], [x, half - 1.6]], 3.2), 21); });
      const rails = [-20, 20].map((y) => box(n * pitch - 8, 5, 5).translate([-(n * pitch - 8) / 2, y - 2.5, 0]));
      return all(...ribs, ...rails).subtract(M.cylinder(200, 120, 120, 400, true).rotate([0, 90, 0]).translate([0, 0, 131]));
    },
  },
  {
    slug: "bag-clip", title: "Bag sealing clip", categoryId: "kitchen", into: ["cooking", "camping"], materialId: "petg", strength: "everyday", filament: "#e2632b", field: "#f4b698",
    summary: "Fold the bag over the rod and press the channel on. 130 mm wide.",
    description: "For bags of coffee, flour, frozen peas and pet food. Fold the top of the bag over the rod, then press the channel over both. It grips the whole width, where a peg holds one spot. Keep the food in its bag: no print from here is food safe.\n\nTwo parts, printed side by side.",
    keywords: "bag clip seal food coffee chips freezer kitchen pantry",
    build: () => {
      const outer = merge(circle(6.4, 96), C.square([9, 6.4]).translate([-4.5, -6.4]));
      const channel = outer.subtract(circle(4.25, 96)).subtract(poly([[0, 0], [-8, 11], [8, 11]])).offset(-0.35, "Round", 2, 24).offset(0.35, "Round", 2, 24);
      const lay = (c: Parameters<typeof up>[0], l: number) => up(c, l).rotate([90, 0, 90]);
      const rodShape = circle(3.45, 96).intersect(C.square([10, 10], true).translate([0, 2.4]));
      const tab = chamfered(roundRect(18, 13, 4), 5.2, 1).translate([137, 0, 0]);
      return all(lay(channel, 130).translate([0, 0, 6.4]), all(lay(rodShape, 134).translate([0, 0, 2.6]), tab).translate([-2, 20, 0]));
    },
  },
  {
    slug: "parts-bin", title: "Stacking parts bin", categoryId: "workshop", into: ["electronics", "models", "woodwork"], materialId: "pla", strength: "everyday", filament: "#2b6cb0", field: "#a3c4e4",
    summary: "Open-fronted bin for screws and small parts. The rim locks into the next one.",
    description: "The front dips so you can see in and get your fingers to the bottom, even with three more stacked on top. A 3 mm step under each bin sits inside the rim of the one below.\n\n98 by 74 mm, 48 mm tall. Order a few and they line up on a shelf.",
    keywords: "bin box screws organiser storage drawer garage stack bolts lego",
    build: () => {
      const o = roundRect(98, 74, 7), t = 2.2;
      const shell = all(up(o.offset(-t - 0.5, "Round", 2, 48), 4), up(o, 45).translate([0, 0, 3])).subtract(up(o.offset(-t, "Round", 2, 48), 60).translate([0, 0, 6]));
      const dip = side(poly(curve([[-31, 60], [-28, 44], [-21, 27], [-10, 20], [10, 20], [21, 27], [28, 44], [31, 60]], 12)), 40).rotate([90, 0, 0]).translate([0, -20, 0]);
      const label = side(roundRect(40, 11, 2), 1).rotate([90, 0, 0]).translate([0, -36.4, 11.5]);
      return shell.subtract(dip).subtract(label);
    },
  },
  {
    slug: "pipe-clip-25", title: "Pipe clip, 25 mm", categoryId: "parts", into: ["gardening", "boats"], materialId: "asa", strength: "strong", filament: "#8b9099", field: "#d3d6da",
    summary: "Snap-in saddle for 25 mm conduit, poly pipe or a pool hose. Two screws.",
    description: "Screw it down, then push the pipe in. The jaws are made to spread and close behind it, and to let go when you pull.\n\nASA stands up to sunlight better than the other plastics here, so it is the one for outdoors. For indoor conduit, switch to PETG and it will cost a little less.",
    keywords: "pipe clamp conduit hose pool irrigation saddle bracket garden plumbing",
    build: () => {
      const cy = 18.4, ring = circle(16.4, 128).subtract(circle(12.75, 128)).subtract(poly([[0, 0], [-24, 24], [0, 60], [24, 24]])).translate([0, cy]);
      const tips = [-1, 1].map((s) => circle(2.1, 40).translate([s * 11.7, cy + 11.4]));
      const profile = merge(ring, ...tips, roundRect(66, 5.4, 1.5).translate([0, 2.7]), C.square([15, 6], true).translate([0, 4.4])).offset(2.4, "Round", 2, 48).offset(-2.4, "Round", 2, 48).subtract(circle(12.75, 128).translate([0, cy]));
      const hole = (x: number) => screw(0, 0, 5.4).rotate([-90, 0, 0]).translate([x, 0, 9]);
      return side(profile, 18).subtract(all(hole(-25), hole(25)));
    },
  },
  {
    slug: "chair-foot-25", title: "Chair foot for 25 mm tube", categoryId: "parts", into: ["fixing"], materialId: "tpu", strength: "strong", filament: "#26282c", field: "#c5b8a4",
    summary: "Flexible cap that grips inside and out. For chairs that scratch the floor and scrape.",
    description: "Slides over the end of a round 25 mm steel tube. Eight ribs inside take up small differences in size and hold on to the tube.\n\nPrinted in flexible TPU with a 6 mm solid base, because that is the part that wears.",
    keywords: "chair leg cap foot rubber floor protector tube furniture stool replacement",
    build: () => {
      const cup = all(chamfered(circle(16.4, 128), 8, 0.6, 1.2), up(circle(16.4, 128), 24, { top: 0.93 }).translate([0, 0, 8])).subtract(rod(12.9, 40, 12.9, 128).translate([0, 0, 6]));
      const ribs = Array.from({ length: 8 }, (_, i) => rod(1, 25, 0.8, 24).translate([13.1, 0, 5.5]).rotate([0, 0, i * 45]));
      const rings = [5, 9, 13].map((r) => up(circle(r + 0.7, 96).subtract(circle(r - 0.7, 96)), 1.2).translate([0, 0, -0.2]));
      return all(cup, ...ribs.map((r) => r.intersect(rod(15, 30).translate([0, 0, 5])))).subtract(all(...rings));
    },
  },
  {
    slug: "marble-maze", title: "Pocket marble maze", categoryId: "play", into: ["games"], materialId: "pla", strength: "display", filament: "#b4325f", field: "#e8b2c5",
    summary: "Tilt an 8 mm ball bearing from one corner to the other. There is one way through.",
    description: "Walls are high enough to keep the ball in when you tilt it, and low enough to fish it out. The start and finish are the two round pockets.\n\n112 mm square. You need one 8 mm ball bearing, from a bike shop. Not for children under three, who could swallow it.",
    keywords: "game toy maze puzzle marble ball kids travel fidget",
    build: () => {
      const n = 9, cell = 11.6, t = 1.8;
      // A small fixed-seed generator, so everybody gets the same maze and it can be checked by hand.
      let seed = 20260117;
      const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
      const open = new Set<string>(), seen = new Set(["0,0"]), stack: P[] = [[0, 0]];
      while (stack.length) {
        const [x, y] = stack.at(-1)!;
        const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as P[]).map(([a, b]) => [x + a, y + b] as P).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && !seen.has(`${a},${b}`));
        if (!next.length) { stack.pop(); continue; }
        const [a, b] = next[Math.floor(rnd() * next.length)];
        seen.add(`${a},${b}`);
        open.add([`${x},${y}`, `${a},${b}`].sort().join("|"));
        stack.push([a, b]);
      }
      const walls: ReturnType<typeof stroke>[] = [], s = (n * cell) / 2;
      const isOpen = (a: P, b: P) => open.has([a.join(","), b.join(",")].sort().join("|"));
      for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
        if (x < n - 1 && !isOpen([x, y], [x + 1, y])) walls.push(stroke([[(x + 1) * cell - s, y * cell - s], [(x + 1) * cell - s, (y + 1) * cell - s]], t));
        if (y < n - 1 && !isOpen([x, y], [x, y + 1])) walls.push(stroke([[x * cell - s, (y + 1) * cell - s], [(x + 1) * cell - s, (y + 1) * cell - s]], t));
      }
      const frame = roundRect(112, 112, 7);
      const pocket = (x: number, y: number) => rod(4.6, 3, 5, 48).translate([x, y, 1.4]);
      return all(up(frame, 2.6), up(frame.subtract(C.square([2 * s - 0.4, 2 * s - 0.4], true)), 10.5), up(merge(...walls), 9)).subtract(all(pocket(-s + cell / 2, -s + cell / 2), pocket(s - cell / 2, s - cell / 2)));
    },
  },
  {
    slug: "shelf-bracket", title: "Trussed shelf bracket", categoryId: "home", materialId: "petg", strength: "strong", filament: "#f5f3ee", field: "#b9c7b4",
    summary: "A 139 mm arm for a shelf up to 160 mm deep. Three screws into the wall, three up into the shelf.",
    description: "The diagonal web carries the load and leaves the middle open, so it uses about half the plastic of a solid bracket. It prints on its side, which puts the layers in line with the load.\n\nUse two or more per shelf, fixed into studs. We have not load-tested it, so do not trust it with anything that would hurt someone if it fell.",
    keywords: "shelf bracket support wall mount books kitchen timber",
    build: () => {
      const W = 136, H = 104, t = 7;
      const frame = merge(stroke([[t / 2, t / 2], [t / 2, H - t / 2]], t), stroke([[t / 2, H - t / 2], [W, H - t / 2]], t), stroke([[t / 2, 8], [W - 6, H - t / 2]], 6.4));
      const web = [[[t, 34], [34, H - t]], [[t, 66], [34, H - t]], [[34, 34], [34, H - t]], [[34, 34], [66, H - t]], [[66, 58], [66, H - t]], [[66, 58], [96, H - t]]].map(([a, b]) => stroke([a, b] as P[], 3.6));
      const profile = merge(frame, ...web).offset(3, "Round", 2, 48).offset(-3, "Round", 2, 48);
      // The web sits against the bed and the screws go through the part of the flange that stands above it.
      const wall = (y: number) => screw(0, 0, t, 4.5, 9).rotate([0, 90, 0]).translate([0, y, 16]);
      const shelf = (x: number) => screw(0, 0, t, 4, 8).rotate([90, 0, 0]).translate([x, H, 16]);
      const flange = all(box(t, H, 22), box(W, t, 22).translate([0, H - t, 0]));
      return all(side(profile, 10), flange.intersect(side(profile.offset(0.01), 22))).subtract(all(wall(16), wall(50), wall(84), shelf(48), shelf(82), shelf(118)));
    },
  },
  {
    slug: "plant-labels", title: "Garden labels, set of six", categoryId: "garden", into: ["gardening"], materialId: "petg", strength: "display", filament: "#ece7da", field: "#8fb573",
    summary: "Angled faces you can read standing up. Write on them with a paint marker.",
    description: "Push the spike into the bed and the name faces you, not the sky. Printed surfaces are slightly rough, which helps a paint marker or a pencil.\n\nEach one is 110 mm long. Choose ASA if they will sit in full sun all year.",
    keywords: "plant label marker garden seed herb vegetable stake sign",
    build: () => {
      const one = all(chamfered(merge(roundRect(46, 24, 5).translate([0, 36]), poly([[-6, 28], [6, 28], [4.4, -40], [0, -62], [-4.4, -40]])).offset(2, "Round", 2, 32).offset(-2, "Round", 2, 32), 2.6, 0.6), up(stroke([[0, -48], [0, 22]], 2.2), 4.6));
      const pair = (x: number) => all(one, one.rotate([0, 0, 180]).translate([31, 0, 0])).translate([x, 0, 0]);
      return all(pair(0), pair(62), pair(124));
    },
  },
];
