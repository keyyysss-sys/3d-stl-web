/**
 * Works out what someone typing into the search box wants. Plain weighted rules rather than a
 * language model: it answers instantly, costs nothing, sends nobody's words to a third party,
 * and every decision can be tested.
 */
export type Intent = "find" | "upload" | "design" | "fix" | "maker" | "designer";

export type Routed = {
  intent: Intent;
  /** What is left once the request wording is removed. Used to search the library. */
  keywords: string;
  /** Text after "near" or "in", to be looked up as a suburb. */
  place: string | null;
  specialisation: string | null;
};

type Rule = [RegExp, Partial<Record<Intent, number>>];

const RULES: Rule[] = [
  // They already have a file.
  [/\b(stl|3mf|obj|stp|step file|gcode|g-code)s?\b/, { upload: 5 }],
  [/\b(have|got|with|my|this|a|the)\s+(own\s+)?(3d\s+)?(print\s+)?(file|model|cad file)s?\b/, { upload: 3 }],
  [/\bupload/, { upload: 4 }],
  [/\bprint (it|this|my|these|them)\b/, { upload: 2 }],

  // Something is broken or missing.
  [/\b(broke|broken|snapped|cracked|worn|stripped|damaged|melted|lost|missing)\b/, { fix: 4 }],
  [/\b(replacement|replace|spare)\b/, { fix: 3 }],
  [/\b(recreate|re-create|replicate|remake|copy of|duplicate)\b/, { fix: 3, design: 1 }],
  [/\b(fix|repair|mend)(ing)?\b/, { fix: 3 }],
  [/\b(discontinued|no longer (made|sold|available)|can'?t (buy|find|get))\b/, { fix: 3 }],
  [/\b(washing machine|dishwasher|fridge|dryer|vacuum|appliance|blender|lawn ?mower|caravan)\b/, { fix: 1 }],
  // A damaged file needs someone to repair it, not a printer.
  [/\b(broken|damaged|corrupt\w*) (\w+ )?(file|mesh|model|stl|3mf)\b/, { fix: -7, upload: -8, design: 6 }],

  // They want someone to draw it.
  [/\b(somebody|someone|person|anyone|help)\b.*\b(design|draw|model|cad)/, { design: 5 }],
  [/\b(design|draw|model|sketch) (me |up )?(a|an|my|this|something|it)\b/, { design: 4 }],
  [/\b(custom|bespoke|one-?off|from scratch|made to measure)\b/, { design: 3 }],
  [/\b(prototype|prototyping|invention|my idea|an idea|reverse engineer\w*|engineering drawings?)\b/, { design: 4 }],

  // They want a person, not a thing.
  [/\b(?<!reverse[- ])(designer|engineer|draftsperson|drafter|cad (person|expert|freelancer)|(design|engineering|architecture|cad) student)s?\b/, { designer: 5 }],
  [/\b((3d )?print(ing)? (service|shop|place|bureau)|3d printers?|makers?)\b/, { maker: 4 }],
  [/\b(who|someone|somebody|anyone)\b.*\bprints?\b/, { maker: 2, upload: 1 }],
  [/\b(near me|nearby|close by|local)\b/, { maker: 2 }],
];

const SPECIALISATIONS: [RegExp, string][] = [
  [/\b(repair|fix|split|broken|damaged) (\w+ ){0,3}(file|mesh|model|stl|3mf)\b/, "print-prep"],
  [/\b(broken|snapped|cracked|replacement|spare|recreate|discontinued)\b/, "replacement"],
  [/\breverse[- ]engineer|\bscan\b/, "reverse"],
  [/\b(engineering )?drawings?\b|\bblueprints?\b/, "drawings"],
  [/\b(architect\w*|building|house model|floor ?plan)\b/, "architecture"],
  [/\b(prototype|prototyping|invention)\b/, "prototyping"],
  [/\b(gear|bearing|hinge|mechanism|load|torque|bracket)\b/, "mechanical"],
  [/\b(product|mass produce|manufactur\w*)\b/, "product"],
  [/\b(figurine|figure|miniature|statue|trophy|gift)\b/, "custom"],
];

const STOP = new Set(
  `a an and any anyone are can could do for from get got have help i i'd i'm id im in is it its like looking make made me mine my near nearby need needs of on one or please
  print printed printer printers printing prints somebody someone something that the their them these this those to up want wants we who with would you your
  design designed designer designers file files find stl 3mf obj step model 3d custom replacement replace spare broken snapped cracked recreate local close by plastic component part parts
  so but just really some buy where`.split(/\s+/),
);

export function routeQuery(raw: string): Routed {
  const text = raw.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim().slice(0, 300);
  const score: Record<Intent, number> = { find: 1.5, upload: 0, design: 0, fix: 0, maker: 0, designer: 0 };
  for (const [re, weights] of RULES) if (re.test(text)) for (const [k, w] of Object.entries(weights)) score[k as Intent] += w;

  // "Find a designer for a bracket" is a search for a person. "Design me a bracket" is a job.
  const intent = (Object.keys(score) as Intent[]).reduce((best, k) => (score[k] > score[best] ? k : best), "find" as Intent);

  const place = /\b(?:near|in|around|close to)\s+(?!me\b|my\b|the\b|a\b|an\b|this\b|petg\b|pla\b|abs\b|asa\b|tpu\b)([a-z][a-z' -]{2,40}?)(?=$|[.,!?]|\s+(?:to|for|who|that|and|with|please)\b)/.exec(text)?.[1]?.trim() ?? null;

  let rest = text;
  if (place) rest = rest.replace(place, " ");
  const keywords = rest.replace(/[^a-z0-9' -]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).join(" ");
  const specialisation = SPECIALISATIONS.find(([re]) => re.test(text))?.[1] ?? null;
  return { intent, keywords, place, specialisation };
}
