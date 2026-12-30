/** Names and business settings in one place. Changing the name here changes it everywhere. */
export const BRAND = {
  /** Working name. Not checked against the trade marks register yet. */
  name: "Fettle",
  tagline: "Find it, fix it, have it made nearby.",
} as const;

export const POLICY = {
  /** Days a price stays good, as long as the maker keeps their rates. */
  quoteDays: 14,
  /** Days we keep a copy of the database, and copies of files that were deleted. `scripts/backup.sh` and the privacy page say the same. */
  keepBackupsDays: 14,
  /** Days after delivery before an order finishes by itself and the maker is paid. */
  daysToCheck: 3,
  /** Extra days after the latest expected arrival before we treat a posted parcel as delivered. */
  daysPastArrival: 5,
  /** Days a confirmed school address keeps a designer at the top of the list before we ask again. */
  studentDays: 365,
  /** Days a designer has a brief to themselves. After that the customer can ask somebody else as well. */
  designerDays: 4,
  /** Days a customer has to review a delivered design before it counts as approved. */
  designReviewDays: 7,
  /** How many makers we ask before putting an order on the waiting list. */
  maxOffers: 6,
  /** Parts the slicer cannot price: how many makers look at one at a time, how many in all, and the hours each has before we ask the next as well. */
  asksAtOnce: 3,
  maxAsks: 9,
  askHours: 24,
  /** Somebody at the payment page keeps their place with the maker this long. After that it goes to whoever pays first. */
  placeKeptMinutes: 10,
  /** For how many prints one internet address can hold a place like that at once. Two full bags, and then some for a whole school. */
  placesAtOnce: 60,
  /** Basket payments left open this long are closed. */
  checkoutMinutes: 60,
  /** How long the worker reads and slices files for one internet address in an hour before everybody else's go first. An ordinary part takes a few seconds. */
  workerSecondsAnHour: 900,
  /** How many emails a day go to one address that somebody typed and nobody has shown to be theirs. */
  mailsToTyped: 40,
  /** Uploads, prices and unfinished payments nobody came back to are deleted after this. */
  keepUnusedDays: 60,
  /** What an email said is deleted after this. That it was sent stays on record. */
  keepEmailDays: 365,
  /** Anonymous counts of which step people reached. */
  keepStepsDays: 400,
} as const;

/**
 * Who runs the site. Fill these in, have a lawyer check the terms, privacy, refunds and prohibited pages, then set `reviewed`.
 * Until then they say that they are drafts.
 */
export const LEGAL: { reviewed: boolean; name: string; abn: string; address: string; law: string; updated: string } = {
  reviewed: false,
  name: "",
  abn: "",
  address: "",
  /** The state or territory whose courts hear a dispute. */
  law: "",
  updated: "2026-12-29",
};

/**
 * The least an adult casual employee in Australia has to be paid an hour: the National Minimum Wage of $26.44 and 25% on
 * top. Shown to designers beside what their own price comes to. Nobody here has to charge it, because they work for
 * themselves. It changes every 1 July and stops showing by itself once `until` has passed.
 * https://www.fairwork.gov.au/tools-and-resources/fact-sheets/minimum-workplace-entitlements/minimum-wages
 */
export const CASUAL_WAGE = { cents: 3305, until: "2027-06-30" } as const;

/** Why a maker passes on a job. The customer never sees which one. */
export const DECLINE_REASONS = ["Too busy right now", "Out of this material or colour", "Printer is out of action", "I do not think this will print well", "This should not be printed", "Something else"] as const;
export const CARRIERS = ["Australia Post", "StarTrack", "Sendle", "Aramex", "CouriersPlease", "Other"] as const;
