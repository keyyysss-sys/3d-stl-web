/** Names and business settings in one place. Changing the name here changes it everywhere. */
export const BRAND = {
  /** Working name. Not checked against the trade marks register yet. */
  name: "Fettle",
  tagline: "Find it, fix it, have it made nearby.",
} as const;

export const POLICY = {
  /** Days after delivery before an order finishes by itself and the maker is paid. */
  daysToCheck: 3,
  /** Extra days after the latest expected arrival before we treat a posted parcel as delivered. */
  daysPastArrival: 5,
  /** Days a customer has to review a delivered design before it counts as approved. */
  designReviewDays: 7,
  /** How many makers we ask before putting an order on the waiting list. */
  maxOffers: 6,
  /** Basket payments left open this long are closed. */
  checkoutMinutes: 60,
} as const;

/** Why a maker passes on a job. The customer never sees which one. */
export const DECLINE_REASONS = ["Too busy right now", "Out of this material or colour", "Printer is out of action", "I do not think this will print well", "This should not be printed", "Something else"] as const;
export const CARRIERS = ["Australia Post", "StarTrack", "Sendle", "Aramex", "CouriersPlease", "Other"] as const;
