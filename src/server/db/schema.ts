import { sql, type SQL } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  bigserial,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { uuidv7 } from "../../lib/ids";
import { MODEL_FORMATS } from "../mesh/types";

/* -------------------------------------------------------------------------- */
/* helpers                                                                    */
/* -------------------------------------------------------------------------- */

const id = () => uuid("id").primaryKey().$defaultFn(() => uuidv7());
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () =>
  at("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
/** Money is always integer cents, never negative unless the column says otherwise. */
const cents = (name: string) => integer(name);
/** A day on the calendar, as `2026-04-20`. */
const day = (name: string) => date(name, { mode: "string" });

/**
 * What must be true of every row, whoever writes it. Always use this and never `check` itself: to Postgres, a check that comes out as
 * "unknown" has passed, so `size > 0` lets in a size that is missing. Here unknown is a no.
 */
const rule = (name: string, mustBe: SQL) => check(name, sql`(${mustBe}) is true`);
/** NaN counts as more than any number, so "above zero" alone lets it in. */
const real = (c: AnyPgColumn) => sql`(${c} > 0 and ${c} < 'Infinity')`;
/** A point, or no point. Half a point is neither. */
const place = (lat: AnyPgColumn, lng: AnyPgColumn) => sql`(num_nonnulls(${lat}, ${lng}) = 0 or (${lat} between -90 and 90 and ${lng} between -180 and 180))`;
const stars = (sum: AnyPgColumn, count: AnyPgColumn) => sql`${count} >= 0 and ${sum} between ${count} and ${count} * 5`;
/** Our own words, written out for a rule. */
const oneOf = (words: readonly string[]) => sql.raw(`(${words.map((w) => `'${w}'`).join(", ")})`);

/* -------------------------------------------------------------------------- */
/* enums                                                                      */
/* -------------------------------------------------------------------------- */

export const userRole = pgEnum("user_role", ["member", "support", "admin"]);
export const auState = pgEnum("au_state", ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT"]);
export const geoPrecision = pgEnum("geo_precision", ["address", "device", "locality"]);
export const providerStatus = pgEnum("provider_status", ["draft", "pending_review", "active", "suspended"]);
export const printerStatus = pgEnum("printer_status", ["active", "paused", "retired"]);
export const verification = pgEnum("verification", ["unverified", "pending", "verified", "rejected"]);
export const enclosureKind = pgEnum("enclosure_kind", ["open", "optional", "enclosed"]);
export const filtrationKind = pgEnum("filtration_kind", ["none", "optional", "carbon", "unconfirmed"]);
export const materialSupport = pgEnum("material_support", ["stock", "needs_upgrade", "not_supported"]);
export const factSource = pgEnum("fact_source", [
  "manufacturer_spec",
  "manufacturer_support",
  "manufacturer_store",
  "slicer_profile",
]);
export const profileKind = pgEnum("profile_kind", ["machine", "process", "filament"]);
export const quality = pgEnum("print_quality", ["fast", "standard", "fine"]);
export const strength = pgEnum("print_strength", ["display", "everyday", "strong"]);
export const deliveryMethod = pgEnum("delivery_method", ["ship", "collect"]);
export const filePurpose = pgEnum("file_purpose", [
  "model",
  "photo",
  "portfolio",
  "attachment",
  "delivery",
  "derived",
]);
export const fileStatus = pgEnum("file_status", ["pending", "stored", "rejected"]);
export const analysisStatus = pgEnum("analysis_status", ["queued", "running", "ready", "failed"]);
export const sliceStatus = pgEnum("slice_status", ["queued", "running", "done", "failed"]);
export const quoteStatus = pgEnum("quote_status", [
  "analysing",
  "slicing",
  "priced",
  "needs_manual",
  "manual_requested",
  "ordered",
  "expired",
]);
export const quoteBasis = pgEnum("quote_basis", ["sliced", "manual"]);
export const orderKind = pgEnum("order_kind", ["print", "design"]);
export const orderStatus = pgEnum("order_status", [
  "awaiting_payment",
  "finding_maker",
  "accepted",
  "printing",
  "ready",
  "dispatched",
  "delivered",
  "in_progress",
  "completed",
  "needs_customer",
  "waitlisted",
  "cancelled",
  "refunded",
]);
export const assignmentStatus = pgEnum("assignment_status", [
  "offered",
  "accepted",
  "declined",
  "expired",
  "withdrawn",
  "cancelled_by_maker",
  "fulfilled",
]);
export const actorType = pgEnum("actor_type", ["customer", "maker", "designer", "staff", "system"]);
export const checkoutStatus = pgEnum("checkout_status", ["open", "paid", "expired"]);
export const paymentProvider = pgEnum("payment_provider", ["stripe", "simulated"]);
export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "succeeded",
  "failed",
  "expired",
  "partially_refunded",
  "refunded",
]);
export const refundStatus = pgEnum("refund_status", ["requested", "approved", "processing", "succeeded", "failed", "declined"]);
export const transferStatus = pgEnum("transfer_status", ["pending", "blocked", "paid", "failed", "reversed"]);
export const payoutStatus = pgEnum("payout_status", ["pending", "in_transit", "paid", "failed", "canceled"]);
export const requestKind = pgEnum("request_kind", ["design", "modify", "repair", "reverse_engineer"]);
export const urgency = pgEnum("urgency", ["flexible", "month", "week", "urgent"]);
export const requestStatus = pgEnum("request_status", ["open", "hired", "closed"]);
export const proposalStatus = pgEnum("proposal_status", ["submitted", "accepted", "declined", "withdrawn"]);
export const projectStage = pgEnum("project_stage", [
  "awaiting_payment",
  "in_progress",
  "delivered",
  "changes_requested",
  "approved",
  "settled",
  "cancelled",
]);
export const availability = pgEnum("availability", ["now", "two_weeks", "booked"]);
export const pricingType = pgEnum("pricing_type", ["fixed", "hourly"]);
export const designStatus = pgEnum("design_status", ["draft", "pending_review", "published", "hidden"]);
export const sourceKind = pgEnum("source_kind", ["first_party", "creator", "git", "api", "link_only"]);
export const syncStatus = pgEnum("sync_status", ["running", "succeeded", "failed"]);
export const reviewStatus = pgEnum("review_status", ["published", "hidden"]);
export const reportStatus = pgEnum("report_status", ["open", "actioned", "dismissed"]);
export const emailStatus = pgEnum("email_status", ["queued", "held", "sent", "delivered", "bounced", "failed"]);
export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "dead"]);

/* -------------------------------------------------------------------------- */
/* identity (Better Auth owns the first five tables)                          */
/* -------------------------------------------------------------------------- */

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    role: userRole("role").notNull().default("member"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // Unique goes by the exact letters, so a second account for the same address in capitals would get past it.
  (t) => [rule("users_email_is_lower", sql`${t.email} = lower(${t.email})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_user_idx").on(t.userId), uniqueIndex("accounts_provider_uq").on(t.providerId, t.accountId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

export const rateLimits = pgTable("rate_limits", {
  id: id(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull().default(0),
  lastRequest: doublePrecision("last_request").notNull().default(0),
});

/** Suburb and town reference data for the location field. */
export const localities = pgTable(
  "localities",
  {
    id: integer("id").primaryKey(),
    name: text("name").notNull(),
    state: auState("state").notNull(),
    postcode: text("postcode").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
  },
  (t) => [
    index("localities_name_idx").on(sql`lower(${t.name}) text_pattern_ops`),
    index("localities_postcode_idx").on(sql`${t.postcode} text_pattern_ops`),
  ],
);

/* -------------------------------------------------------------------------- */
/* files and geometry                                                         */
/* -------------------------------------------------------------------------- */

export const files = pgTable(
  "files",
  {
    id: id(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    /** Anonymous browser id, so uploads survive before an account exists. */
    visitorId: text("visitor_id"),
    purpose: filePurpose("purpose").notNull(),
    status: fileStatus("status").notNull().default("pending"),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    sha256: text("sha256"),
    storageKey: text("storage_key").notNull().unique(),
    /** Set on a copy we made at another size. The file that was sent in stays as it was. */
    resizedFrom: uuid("resized_from").references((): AnyPgColumn => files.id, { onDelete: "set null" }),
    scale: doublePrecision("scale"),
    createdAt: createdAt(),
  },
  (t) => [
    index("files_owner_idx").on(t.ownerId),
    index("files_visitor_idx").on(t.visitorId),
    index("files_sha_idx").on(t.sha256),
    index("files_resized_idx").on(t.resizedFrom),
    rule("files_bytes_ck", sql`${t.bytes} >= 0`),
    rule("files_scale_ck", sql`(${t.scale} is null and ${t.resizedFrom} is null) or ${real(t.scale)}`),
    rule("files_stored_has_hash", sql`${t.status} <> 'stored' or ${t.sha256} is not null`),
  ],
);

export const modelAnalyses = pgTable(
  "model_analyses",
  {
    fileId: uuid("file_id").primaryKey().references(() => files.id, { onDelete: "cascade" }),
    status: analysisStatus("status").notNull().default("queued"),
    format: text("format").notNull(),
    triangles: integer("triangles"),
    /** Millimetres, in the orientation the file was exported in. */
    sizeX: doublePrecision("size_x"),
    sizeY: doublePrecision("size_y"),
    sizeZ: doublePrecision("size_z"),
    volumeMm3: doublePrecision("volume_mm3"),
    areaMm2: doublePrecision("area_mm2"),
    watertight: boolean("watertight"),
    shells: integer("shells"),
    issues: jsonb("issues").$type<ModelIssue[]>().notNull().default([]),
    /** Normalised binary STL used for preview and slicing, whatever was uploaded. */
    meshFileId: uuid("mesh_file_id").references(() => files.id, { onDelete: "set null" }),
    error: text("error"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("model_analyses_mesh_idx").on(t.meshFileId),
    rule(
      "model_analyses_ready_has_size",
      sql`${t.status} <> 'ready' or (${t.triangles} > 0 and ${real(t.sizeX)} and ${real(t.sizeY)} and ${real(t.sizeZ)})`,
    ),
    rule("model_analyses_format_ck", sql`${t.format} in ${oneOf(MODEL_FORMATS)}`),
  ],
);

export type ModelIssue = { code: string; severity: "info" | "warning" | "blocking"; message: string };

/* -------------------------------------------------------------------------- */
/* printer knowledge base                                                     */
/* -------------------------------------------------------------------------- */

export const materials = pgTable("materials", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  position: smallint("position").notNull(),
  /** One plain sentence for someone who has never printed anything. */
  goodFor: text("good_for").notNull(),
  watchOut: text("watch_out").notNull(),
  heatC: integer("heat_c"),
  outdoors: boolean("outdoors").notNull().default(false),
  flexible: boolean("flexible").notNull().default(false),
  needsEnclosure: boolean("needs_enclosure").notNull().default(false),
  needsFiltration: boolean("needs_filtration").notNull().default(false),
  needsHardenedNozzle: boolean("needs_hardened_nozzle").notNull().default(false),
});

export const printerModels = pgTable(
  "printer_models",
  {
    id: text("id").primaryKey(),
    manufacturer: text("manufacturer").notNull(),
    model: text("model").notNull(),
    technology: text("technology").notNull().default("FDM"),
    buildX: integer("build_x").notNull(),
    buildY: integer("build_y").notNull(),
    buildZ: integer("build_z").notNull(),
    /** Smaller of the manufacturer figure and the slicer profile; what we quote against. */
    usableX: integer("usable_x").notNull(),
    usableY: integer("usable_y").notNull(),
    usableZ: integer("usable_z").notNull(),
    maxNozzleC: integer("max_nozzle_c").notNull(),
    maxBedC: integer("max_bed_c").notNull(),
    enclosure: enclosureKind("enclosure").notNull(),
    filtration: filtrationKind("filtration").notNull(),
    stockNozzle: text("stock_nozzle").notNull(),
    stockNozzleHardened: boolean("stock_nozzle_hardened").notNull(),
    limitations: text("limitations").notNull().default(""),
    verifiedOn: day("verified_on").notNull(),
  },
  (t) => [
    rule("printer_models_ck", sql`${t.usableX} between 1 and ${t.buildX} and ${t.usableY} between 1 and ${t.buildY} and ${t.usableZ} between 1 and ${t.buildZ} and ${t.maxNozzleC} > 0 and ${t.maxBedC} >= 0`),
  ],
);

/** One row per checked fact, so a disagreement between sources stays visible. */
export const printerModelFacts = pgTable(
  "printer_model_facts",
  {
    id: id(),
    modelId: text("model_id").notNull().references(() => printerModels.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    value: text("value").notNull(),
    sourceType: factSource("source_type").notNull(),
    sourceUrl: text("source_url").notNull(),
    checkedOn: day("checked_on").notNull(),
    note: text("note"),
    conflicts: boolean("conflicts").notNull().default(false),
  },
  (t) => [uniqueIndex("printer_model_facts_uq").on(t.modelId, t.field, t.sourceUrl)],
);

export const modelMaterials = pgTable(
  "model_materials",
  {
    modelId: text("model_id").notNull().references(() => printerModels.id, { onDelete: "cascade" }),
    materialId: text("material_id").notNull().references(() => materials.id, { onDelete: "cascade" }),
    support: materialSupport("support").notNull(),
    requirement: text("requirement"),
  },
  (t) => [primaryKey({ columns: [t.modelId, t.materialId] }), index("model_materials_material_idx").on(t.materialId)],
);

/** Flattened slicer profiles, content-addressed. A quote points at the exact rows it used. */
export const slicerProfiles = pgTable(
  "slicer_profiles",
  {
    id: id(),
    kind: profileKind("kind").notNull(),
    modelId: text("model_id").notNull().references(() => printerModels.id, { onDelete: "restrict" }),
    nozzleMm: doublePrecision("nozzle_mm").notNull(),
    quality: quality("quality"),
    materialId: text("material_id").references(() => materials.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slicer: text("slicer").notNull(),
    slicerVersion: text("slicer_version").notNull(),
    sha256: text("sha256").notNull(),
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    isCurrent: boolean("is_current").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("slicer_profiles_content_uq").on(t.kind, t.modelId, t.nozzleMm, t.name, t.sha256),
    uniqueIndex("slicer_profiles_current_machine").on(t.modelId, t.nozzleMm).where(sql`${t.isCurrent} and ${t.kind} = 'machine'`),
    uniqueIndex("slicer_profiles_current_process")
      .on(t.modelId, t.nozzleMm, t.quality)
      .where(sql`${t.isCurrent} and ${t.kind} = 'process'`),
    uniqueIndex("slicer_profiles_current_filament")
      .on(t.modelId, t.nozzleMm, t.materialId)
      .where(sql`${t.isCurrent} and ${t.kind} = 'filament'`),
    rule("slicer_profiles_nozzle_ck", sql`${t.nozzleMm} between 0.1 and 2`),
    rule("slicer_profiles_shape", sql`(${t.kind} = 'process') = (${t.quality} is not null) and (${t.kind} = 'filament') = (${t.materialId} is not null)`),
  ],
);

/* -------------------------------------------------------------------------- */
/* makers and their printers                                                  */
/* -------------------------------------------------------------------------- */

/** Stripe connected account. One per person, shared if they both print and design. */
export const payoutAccounts = pgTable("payout_accounts", {
  id: id(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "restrict" }),
  provider: paymentProvider("provider").notNull(),
  providerAccountId: text("provider_account_id").notNull().unique(),
  transfersActive: boolean("transfers_active").notNull().default(false),
  payoutsActive: boolean("payouts_active").notNull().default(false),
  requirementsDue: jsonb("requirements_due").$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const makers = pgTable(
  "makers",
  {
    id: id(),
    userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "restrict" }),
    slug: text("slug").notNull().unique(),
    displayName: text("display_name").notNull(),
    bio: text("bio").notNull().default(""),
    /** What they are into, from lib/hobbies.ts, and the colour of their mat, from lib/mats.ts. Neither decides who gets work. */
    into: text("into").array().notNull().default(sql`'{}'::text[]`),
    mat: text("mat").notNull().default("green"),
    status: providerStatus("status").notNull().default("draft"),
    pausedAt: at("paused_at"),
    abn: text("abn"),
    gstRegistered: boolean("gst_registered").notNull().default(false),
    /* Private: never selected by public queries. */
    addressLine1: text("address_line1"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    precision: geoPrecision("precision"),
    /* Public. The point is shifted from the real one so distances cannot be used to find a home. */
    suburb: text("suburb").notNull(),
    state: auState("state").notNull(),
    postcode: text("postcode").notNull(),
    publicLat: doublePrecision("public_lat"),
    publicLng: doublePrecision("public_lng"),
    /* Capacity and timing. */
    dailyPrintHours: doublePrecision("daily_print_hours").notNull().default(10),
    maxOpenJobs: integer("max_open_jobs").notNull().default(4),
    handlingDays: smallint("handling_days").notNull().default(1),
    cutoffHour: smallint("cutoff_hour").notNull().default(12),
    workdays: smallint("workdays").array().notNull().default(sql`'{1,2,3,4,5}'::smallint[]`),
    offersShipping: boolean("offers_shipping").notNull().default(true),
    offersCollection: boolean("offers_collection").notNull().default(false),
    collectionNotes: text("collection_notes").notNull().default(""),
    ratingSum: integer("rating_sum").notNull().default(0),
    ratingCount: integer("rating_count").notNull().default(0),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("makers_live_idx").on(t.publicLat, t.publicLng).where(sql`${t.status} = 'active' and ${t.pausedAt} is null`),
    rule("makers_abn_ck", sql`${t.abn} is null or ${t.abn} ~ '^[0-9]{11}$'`),
    rule("makers_gst_needs_abn", sql`not ${t.gstRegistered} or ${t.abn} is not null`),
    rule("makers_hours_ck", sql`${t.dailyPrintHours} > 0 and ${t.dailyPrintHours} <= 24`),
    rule("makers_timing_ck", sql`${t.handlingDays} between 0 and 30 and ${t.cutoffHour} between 0 and 23 and ${t.maxOpenJobs} between 1 and 200`),
    rule("makers_active_is_located", sql`${t.status} <> 'active' or (${t.lat} is not null and ${t.lng} is not null and ${t.publicLat} is not null and ${t.publicLng} is not null)`),
    rule("makers_place_ck", sql`${place(t.lat, t.lng)} and ${place(t.publicLat, t.publicLng)}`),
    rule("makers_rating_ck", stars(t.ratingSum, t.ratingCount)),
    rule("makers_offers_something", sql`${t.offersShipping} or ${t.offersCollection}`),
    rule("makers_workdays_ck", sql`cardinality(${t.workdays}) > 0 and ${t.workdays} <@ '{0,1,2,3,4,5,6}'::smallint[]`),
  ],
);

/** A shipping price the maker has committed to. Never a guess at a carrier's price. */
export const makerShippingRates = pgTable(
  "maker_shipping_rates",
  {
    id: id(),
    makerId: uuid("maker_id").notNull().references(() => makers.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    sameStateOnly: boolean("same_state_only").notNull().default(false),
    priceCents: cents("price_cents").notNull(),
    maxGrams: integer("max_grams").notNull(),
    maxLongestMm: integer("max_longest_mm").notNull(),
    transitDaysMin: smallint("transit_days_min").notNull(),
    transitDaysMax: smallint("transit_days_max").notNull(),
  },
  (t) => [
    index("maker_shipping_rates_maker_idx").on(t.makerId),
    rule("maker_shipping_rates_ck", sql`${t.priceCents} >= 0 and ${t.maxGrams} > 0 and ${t.maxLongestMm} > 0 and ${t.transitDaysMin} >= 0 and ${t.transitDaysMax} >= ${t.transitDaysMin}`),
  ],
);

export const printers = pgTable(
  "printers",
  {
    id: id(),
    makerId: uuid("maker_id").notNull().references(() => makers.id, { onDelete: "cascade" }),
    modelId: text("model_id").notNull().references(() => printerModels.id, { onDelete: "restrict" }),
    nickname: text("nickname").notNull(),
    status: printerStatus("status").notNull().default("active"),
    verification: verification("verification").notNull().default("pending"),
    nozzleMm: doublePrecision("nozzle_mm").notNull().default(0.4),
    nozzleHardened: boolean("nozzle_hardened").notNull().default(false),
    hasEnclosure: boolean("has_enclosure").notNull().default(false),
    hasFiltration: boolean("has_filtration").notNull().default(false),
    limitations: text("limitations").notNull().default(""),
    hourlyRateCents: cents("hourly_rate_cents").notNull(),
    setupFeeCents: cents("setup_fee_cents").notNull(),
    minimumJobCents: cents("minimum_job_cents").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("printers_maker_idx").on(t.makerId),
    index("printers_model_idx").on(t.modelId),
    // What lets an order or an offer say "this printer, of this maker" and have the database check it.
    unique("printers_of_maker_uq").on(t.id, t.makerId),
    rule("printers_prices_ck", sql`${t.hourlyRateCents} >= 0 and ${t.setupFeeCents} >= 0 and ${t.minimumJobCents} >= 0`),
    rule("printers_nozzle_ck", sql`${t.nozzleMm} between 0.1 and 2`),
  ],
);

export const printerMaterials = pgTable(
  "printer_materials",
  {
    printerId: uuid("printer_id").notNull().references(() => printers.id, { onDelete: "cascade" }),
    materialId: text("material_id").notNull().references(() => materials.id, { onDelete: "restrict" }),
    pricePerKgCents: cents("price_per_kg_cents").notNull(),
    colours: jsonb("colours").$type<{ name: string; hex: string }[]>().notNull().default([]),
    inStock: boolean("in_stock").notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.printerId, t.materialId] }),
    index("printer_materials_material_idx").on(t.materialId),
    rule("printer_materials_price_ck", sql`${t.pricePerKgCents} > 0`),
  ],
);

/* -------------------------------------------------------------------------- */
/* designers                                                                  */
/* -------------------------------------------------------------------------- */

export const specialisations = pgTable("specialisations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  blurb: text("blurb").notNull(),
  position: smallint("position").notNull(),
});

export const designers = pgTable(
  "designers",
  {
    id: id(),
    userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "restrict" }),
    slug: text("slug").notNull().unique(),
    displayName: text("display_name").notNull(),
    company: text("company"),
    headline: text("headline").notNull(),
    bio: text("bio").notNull().default(""),
    into: text("into").array().notNull().default(sql`'{}'::text[]`),
    mat: text("mat").notNull().default("green"),
    status: providerStatus("status").notNull().default("draft"),
    pausedAt: at("paused_at"),
    yearsExperience: smallint("years_experience").notNull().default(0),
    software: text("software").array().notNull().default(sql`'{}'::text[]`),
    hourlyRateCents: cents("hourly_rate_cents"),
    minimumProjectCents: cents("minimum_project_cents").notNull().default(0),
    availability: availability("availability").notNull().default("now"),
    suburb: text("suburb").notNull(),
    state: auState("state").notNull(),
    postcode: text("postcode").notNull(),
    links: jsonb("links").$type<{ label: string; url: string }[]>().notNull().default([]),
    /** All four are empty unless they say they are studying. See people/students.ts. The address is private. */
    course: text("course"),
    school: text("school"),
    schoolEmail: text("school_email"),
    schoolConfirmedAt: at("school_confirmed_at"),
    ratingSum: integer("rating_sum").notNull().default(0),
    ratingCount: integer("rating_count").notNull().default(0),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("designers_status_idx").on(t.status),
    uniqueIndex("designers_school_email").on(t.schoolEmail).where(sql`${t.schoolConfirmedAt} is not null`),
    rule("designers_prices_ck", sql`(${t.hourlyRateCents} is null or ${t.hourlyRateCents} > 0) and ${t.minimumProjectCents} >= 0 and ${t.yearsExperience} >= 0`),
    rule("designers_rating_ck", stars(t.ratingSum, t.ratingCount)),
    rule("designers_school_ck", sql`num_nonnulls(${t.course}, ${t.school}, ${t.schoolEmail}) in (0, 3) and (${t.schoolConfirmedAt} is null or ${t.schoolEmail} is not null)`),
  ],
);

export const designerSpecialisations = pgTable(
  "designer_specialisations",
  {
    designerId: uuid("designer_id").notNull().references(() => designers.id, { onDelete: "cascade" }),
    specialisationId: text("specialisation_id").notNull().references(() => specialisations.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.designerId, t.specialisationId] }), index("designer_spec_idx").on(t.specialisationId)],
);

export const designerServices = pgTable(
  "designer_services",
  {
    id: id(),
    designerId: uuid("designer_id").notNull().references(() => designers.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    pricing: pricingType("pricing").notNull(),
    priceCents: cents("price_cents").notNull(),
    deliveryDays: smallint("delivery_days").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    index("designer_services_designer_idx").on(t.designerId),
    rule("designer_services_ck", sql`${t.priceCents} > 0 and ${t.deliveryDays} > 0`),
  ],
);

export const portfolioItems = pgTable(
  "portfolio_items",
  {
    id: id(),
    designerId: uuid("designer_id").notNull().references(() => designers.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    imageFileId: uuid("image_file_id").references(() => files.id, { onDelete: "set null" }),
    /** Bundled image used by demo accounts only. */
    imagePath: text("image_path"),
    externalUrl: text("external_url"),
    position: smallint("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("portfolio_items_designer_idx").on(t.designerId, t.position), index("portfolio_items_image_file_idx").on(t.imageFileId)],
);

/* -------------------------------------------------------------------------- */
/* design library                                                             */
/* -------------------------------------------------------------------------- */

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  blurb: text("blurb").notNull(),
  position: smallint("position").notNull(),
});

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  /** Whether someone may be paid to print it. Decides if the Print button appears. */
  allowsPaidPrinting: boolean("allows_paid_printing").notNull(),
  requiresAttribution: boolean("requires_attribution").notNull(),
  allowsChanges: boolean("allows_changes").notNull(),
  summary: text("summary").notNull(),
});

export const designSources = pgTable("design_sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: sourceKind("kind").notNull(),
  homepage: text("homepage").notNull(),
  termsUrl: text("terms_url"),
  /** What we may do with it, and why. Shown to staff next to the health status. */
  permission: text("permission").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  syncEveryHours: integer("sync_every_hours"),
  lastSuccessAt: at("last_success_at"),
  cursor: text("cursor"),
});

export const designSyncRuns = pgTable(
  "design_sync_runs",
  {
    id: id(),
    sourceId: text("source_id").notNull().references(() => designSources.id, { onDelete: "cascade" }),
    status: syncStatus("status").notNull().default("running"),
    startedAt: at("started_at").notNull().defaultNow(),
    finishedAt: at("finished_at"),
    seen: integer("seen").notNull().default(0),
    created: integer("created").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    duplicates: integer("duplicates").notNull().default(0),
    skipped: integer("skipped").notNull().default(0),
    error: text("error"),
  },
  (t) => [index("design_sync_runs_source_idx").on(t.sourceId, t.startedAt)],
);

export const designs = pgTable(
  "designs",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    sourceId: text("source_id").notNull().references(() => designSources.id, { onDelete: "restrict" }),
    /** Identifier in the source system, for idempotent sync. */
    sourceRef: text("source_ref").notNull(),
    /** Upstream version this row reflects, so an unchanged item is skipped on the next sync. */
    sourceRevision: text("source_revision"),
    sourceUrl: text("source_url"),
    status: designStatus("status").notNull().default("draft"),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    description: text("description").notNull().default(""),
    creatorName: text("creator_name").notNull(),
    creatorUrl: text("creator_url"),
    creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
    categoryId: text("category_id").notNull().references(() => categories.id, { onDelete: "restrict" }),
    /** The hobbies it is for, from lib/hobbies.ts. A shelf bracket is for nobody in particular, and has none. */
    into: text("into").array().notNull().default(sql`'{}'::text[]`),
    licenceId: text("licence_id").notNull().references(() => licences.id, { onDelete: "restrict" }),
    modelFileId: uuid("model_file_id").references(() => files.id, { onDelete: "restrict" }),
    contentSha: text("content_sha"),
    imagePath: text("image_path"),
    imageFileId: uuid("image_file_id").references(() => files.id, { onDelete: "set null" }),
    /** What the picture is, so a render is never passed off as a photo. */
    imageNote: text("image_note"),
    /** The plastic colour in the picture, so a print starts out looking like what was chosen. */
    shownColour: text("shown_colour"),
    tint: text("tint"),
    defaultMaterialId: text("default_material_id").references(() => materials.id, { onDelete: "set null" }),
    defaultStrength: strength("default_strength").notNull().default("everyday"),
    needsSupports: boolean("needs_supports").notNull().default(false),
    featuredRank: integer("featured_rank"),
    search: text("search").notNull().default(""),
    publishedAt: at("published_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("designs_source_ref_uq").on(t.sourceId, t.sourceRef),
    index("designs_category_idx").on(t.categoryId, t.status),
    index("designs_listing_idx").on(t.status, t.featuredRank, t.publishedAt),
    index("designs_sha_idx").on(t.contentSha),
    index("designs_model_file_idx").on(t.modelFileId),
    index("designs_image_file_idx").on(t.imageFileId),
    index("designs_creator_idx").on(t.creatorId),
    index("designs_search_idx").using("gin", sql`to_tsvector('english', ${t.search})`),
    // The newest come first, and a missing date counts as the newest of all.
    rule("designs_live_has_date", sql`${t.status} <> 'published' or ${t.publishedAt} is not null`),
  ],
);

/* -------------------------------------------------------------------------- */
/* slicing and quotes                                                         */
/* -------------------------------------------------------------------------- */

/** One slicer run. Content-addressed, so the same part on the same setup is only sliced once. */
export const slices = pgTable(
  "slices",
  {
    id: id(),
    key: text("key").notNull().unique(),
    status: sliceStatus("status").notNull().default("queued"),
    meshSha256: text("mesh_sha256").notNull(),
    meshFileId: uuid("mesh_file_id").notNull().references(() => files.id, { onDelete: "cascade" }),
    machineProfileId: uuid("machine_profile_id").notNull().references(() => slicerProfiles.id, { onDelete: "restrict" }),
    processProfileId: uuid("process_profile_id").notNull().references(() => slicerProfiles.id, { onDelete: "restrict" }),
    filamentProfileId: uuid("filament_profile_id").notNull().references(() => slicerProfiles.id, { onDelete: "restrict" }),
    strength: strength("strength").notNull(),
    supports: boolean("supports").notNull(),
    autoOrient: boolean("auto_orient").notNull().default(false),
    /** Read from the G-code the slicer wrote. Never typed in. */
    printSeconds: integer("print_seconds"),
    filamentGrams: doublePrecision("filament_grams"),
    filamentMm: doublePrecision("filament_mm"),
    layers: integer("layers"),
    settings: jsonb("settings").$type<Record<string, string>>().notNull().default({}),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    projectFileId: uuid("project_file_id").references(() => files.id, { onDelete: "set null" }),
    slicerVersion: text("slicer_version"),
    error: text("error"),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("slices_mesh_idx").on(t.meshFileId),
    index("slices_sha_idx").on(t.meshSha256),
    index("slices_machine_idx").on(t.machineProfileId),
    index("slices_process_idx").on(t.processProfileId),
    index("slices_filament_idx").on(t.filamentProfileId),
    index("slices_project_idx").on(t.projectFileId),
    rule("slices_done_has_numbers", sql`${t.status} <> 'done' or (${t.printSeconds} > 0 and ${real(t.filamentGrams)} and ${t.slicerVersion} is not null)`),
  ],
);

export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    visitorId: text("visitor_id").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    status: quoteStatus("status").notNull().default("analysing"),
    title: text("title").notNull(),
    designId: uuid("design_id").references(() => designs.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "set null" }),
    modelFileId: uuid("model_file_id").notNull().references(() => files.id, { onDelete: "restrict" }),
    /* Configuration */
    quantity: integer("quantity").notNull().default(1),
    materialId: text("material_id").notNull().references(() => materials.id, { onDelete: "restrict" }),
    colour: text("colour"),
    quality: quality("quality").notNull().default("standard"),
    strength: strength("strength").notNull().default("everyday"),
    supports: boolean("supports").notNull().default(true),
    autoOrient: boolean("auto_orient").notNull().default(false),
    printerId: uuid("printer_id").references(() => printers.id, { onDelete: "set null" }),
    /** True once the customer picks a printer, so we stop re-choosing for them. */
    printerPinned: boolean("printer_pinned").notNull().default(false),
    delivery: deliveryMethod("delivery").notNull().default("ship"),
    /** A way to send it, by the names delivery/shipping.ts gives them. The price itself is in `price`, so one that has gone only means choosing again. */
    shippingRateId: text("shipping_rate_id"),
    /* Where it is going, as precisely as we know so far */
    destSuburb: text("dest_suburb"),
    destState: auState("dest_state"),
    destPostcode: text("dest_postcode"),
    destLat: doublePrecision("dest_lat"),
    destLng: doublePrecision("dest_lng"),
    destPrecision: geoPrecision("dest_precision"),
    /* Result */
    sliceId: uuid("slice_id").references(() => slices.id, { onDelete: "set null" }),
    basis: quoteBasis("basis"),
    price: jsonb("price").$type<PriceBreakdown>(),
    timing: jsonb("timing").$type<Timing>(),
    problem: text("problem"),
    /** For a price worked out by hand: what the customer said about the part, and where to write if they want to hear about it. */
    askEmail: text("ask_email"),
    askNote: text("ask_note").notNull().default(""),
    /** Set while the quote is in the customer's bag. Kept in the database so a bag survives closing the browser and signing in. */
    baggedAt: at("bagged_at"),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("quotes_visitor_idx").on(t.visitorId, t.createdAt),
    index("quotes_user_idx").on(t.userId, t.createdAt),
    index("quotes_slice_idx").on(t.sliceId),
    index("quotes_printer_idx").on(t.printerId),
    index("quotes_design_idx").on(t.designId),
    index("quotes_project_idx").on(t.projectId),
    index("quotes_file_idx").on(t.modelFileId),
    rule("quotes_place_ck", place(t.destLat, t.destLng)),
    rule("quotes_quantity_ck", sql`${t.quantity} between 1 and 500`),
    rule("quotes_priced_is_complete", sql`${t.status} not in ('priced','ordered') or (${t.price} is not null and ${t.basis} is not null)`),
    rule("quotes_sliced_has_slice", sql`${t.basis} is distinct from 'sliced' or ${t.sliceId} is not null`),
  ],
);

export type PriceBreakdown = {
  materialCents: number;
  machineCents: number;
  setupCents: number;
  minimumTopUpCents: number;
  itemsCents: number;
  shippingCents: number;
  shippingLabel: string;
  shippingSource: "maker" | "auspost" | "collect" | "manual";
  totalCents: number;
  platformFeeCents: number;
  earningsCents: number;
  gstIncludedCents: number;
  grams: number;
  printSeconds: number;
};

export type Timing = {
  dispatchBy: string;
  arriveFrom: string | null;
  arriveTo: string | null;
  transitSource: "maker" | "auspost" | "collect" | null;
  productionDays: number;
  queueHours: number;
};

/** A maker's hand-made price for a part the slicer could not price. */
export const manualQuotes = pgTable(
  "manual_quotes",
  {
    id: id(),
    quoteId: uuid("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
    printerId: uuid("printer_id").notNull().references(() => printers.id, { onDelete: "cascade" }),
    /** Null until the maker answers. */
    itemsCents: cents("items_cents"),
    shippingCents: cents("shipping_cents"),
    productionDays: smallint("production_days"),
    /** What the maker said with their price. */
    note: text("note").notNull().default(""),
    declinedAt: at("declined_at"),
    answeredAt: at("answered_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("manual_quotes_uq").on(t.quoteId, t.printerId),
    index("manual_quotes_printer_idx").on(t.printerId),
    rule("manual_quotes_ck", sql`(${t.answeredAt} is null and num_nonnulls(${t.itemsCents}, ${t.shippingCents}, ${t.productionDays}) = 0) or (${t.answeredAt} is not null and ${t.declinedAt} is null and ${t.itemsCents} > 0 and ${t.shippingCents} >= 0 and ${t.productionDays} > 0)`),
  ],
);

/* -------------------------------------------------------------------------- */
/* checkout and orders                                                        */
/* -------------------------------------------------------------------------- */

/** One payment. Holds one or more orders, because a bag can span several makers. */
export const checkouts = pgTable(
  "checkouts",
  {
    id: id(),
    visitorId: text("visitor_id").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    status: checkoutStatus("status").notNull().default("open"),
    email: text("email").notNull(),
    name: text("name").notNull(),
    totalCents: cents("total_cents").notNull(),
    /** They ticked the box asking for one email if they do not finish. */
    remind: boolean("remind").notNull().default(false),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("checkouts_visitor_idx").on(t.visitorId),
    index("checkouts_user_idx").on(t.userId),
    rule("checkouts_total_ck", sql`${t.totalCents} > 0`),
  ],
);

export type ShipTo = {
  name: string;
  line1: string;
  line2: string | null;
  suburb: string;
  state: string;
  postcode: string;
};

export const orders = pgTable(
  "orders",
  {
    id: id(),
    code: text("code").notNull().unique(),
    kind: orderKind("kind").notNull(),
    status: orderStatus("status").notNull().default("awaiting_payment"),
    checkoutId: uuid("checkout_id").notNull().references(() => checkouts.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    visitorId: text("visitor_id").notNull(),
    email: text("email").notNull(),
    customerName: text("customer_name").notNull(),
    title: text("title").notNull(),
    /** sha256 of the token in the guest link. The token itself is only ever emailed. */
    accessTokenHash: text("access_token_hash").notNull(),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "restrict" }),
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "restrict" }),
    makerId: uuid("maker_id").references(() => makers.id, { onDelete: "restrict" }),
    printerId: uuid("printer_id"),
    designerId: uuid("designer_id").references(() => designers.id, { onDelete: "restrict" }),
    price: jsonb("price").$type<PriceBreakdown>().notNull(),
    totalCents: cents("total_cents").notNull(),
    platformFeeCents: cents("platform_fee_cents").notNull(),
    delivery: deliveryMethod("delivery"),
    /** Prints one maker makes and posts together. Until they are posted they are one job: one answer, one postage, cancelled as one. */
    parcelId: uuid("parcel_id"),
    shipTo: jsonb("ship_to").$type<ShipTo>(),
    destLat: doublePrecision("dest_lat"),
    destLng: doublePrecision("dest_lng"),
    dispatchBy: day("dispatch_by"),
    arriveFrom: day("arrive_from"),
    arriveTo: day("arrive_to"),
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    trackingUrl: text("tracking_url"),
    placedAt: at("placed_at"),
    dispatchedAt: at("dispatched_at"),
    deliveredAt: at("delivered_at"),
    completedAt: at("completed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Backing out of the payment page cancels the order, and the same quote can then be tried again.
    uniqueIndex("orders_one_live_per_quote").on(t.quoteId).where(sql`${t.status} <> 'cancelled'`),
    uniqueIndex("orders_one_live_per_project").on(t.projectId).where(sql`${t.status} <> 'cancelled'`),
    // The two above leave out cancelled orders, so they cannot answer "does any order need this price?", which deleting one asks.
    index("orders_quote_idx").on(t.quoteId),
    index("orders_project_idx").on(t.projectId),
    index("orders_checkout_idx").on(t.checkoutId),
    index("orders_parcel_idx").on(t.parcelId).where(sql`${t.parcelId} is not null`),
    index("orders_user_idx").on(t.userId, t.createdAt),
    index("orders_visitor_idx").on(t.visitorId),
    index("orders_email_idx").on(sql`lower(${t.email})`),
    index("orders_maker_idx").on(t.makerId, t.status),
    index("orders_printer_idx").on(t.printerId, t.status),
    index("orders_designer_idx").on(t.designerId, t.status),
    index("orders_status_idx").on(t.status, t.createdAt),
    rule("orders_kind_shape", sql`(${t.kind} = 'print' and ${t.quoteId} is not null and ${t.delivery} is not null and num_nonnulls(${t.projectId}, ${t.designerId}) = 0) or (${t.kind} = 'design' and ${t.projectId} is not null and ${t.designerId} is not null and num_nonnulls(${t.quoteId}, ${t.makerId}, ${t.delivery}) = 0)`),
    rule("orders_money_ck", sql`${t.totalCents} > 0 and ${t.platformFeeCents} >= 0 and ${t.platformFeeCents} <= ${t.totalCents}`),
    rule("orders_price_adds_up", sql`(${t.price} ->> 'totalCents')::int = ${t.totalCents} and (${t.price} ->> 'platformFeeCents')::int = ${t.platformFeeCents} and (${t.price} ->> 'itemsCents')::int + (${t.price} ->> 'shippingCents')::int = ${t.totalCents} and (${t.price} ->> 'earningsCents')::int = ${t.totalCents} - ${t.platformFeeCents}`),
    foreignKey({ name: "orders_printer_is_the_makers", columns: [t.printerId, t.makerId], foreignColumns: [printers.id, printers.makerId] }).onDelete("restrict"),
    // A pair with one half missing is never looked up, so both or neither.
    rule("orders_maker_and_printer", sql`num_nonnulls(${t.makerId}, ${t.printerId}) in (0, 2)`),
    rule("orders_place_ck", place(t.destLat, t.destLng)),
    rule("orders_dates_in_order", sql`num_nonnulls(${t.arriveFrom}, ${t.arriveTo}) = 0 or (${t.dispatchBy} <= ${t.arriveFrom} and ${t.arriveFrom} <= ${t.arriveTo})`),
    rule("orders_stage_has_its_date", sql`(${t.status} = 'cancelled' or (${t.status} = 'awaiting_payment') = (${t.placedAt} is null)) and (${t.status} <> 'dispatched' or ${t.dispatchedAt} is not null) and (${t.status} not in ('delivered', 'completed') or ${t.deliveredAt} is not null) and (${t.status} <> 'completed' or ${t.completedAt} is not null)`),
    rule("orders_parcel_is_posted", sql`${t.parcelId} is null or (${t.kind} = 'print' and ${t.delivery} = 'ship')`),
    rule("orders_ship_has_address", sql`${t.delivery} is distinct from 'ship' or (${t.shipTo} ?& array['name', 'line1', 'suburb'] and ${t.shipTo} ->> 'state' in ${oneOf(auState.enumValues)} and ${t.shipTo} ->> 'postcode' ~ '^[0-9]{4}$')`),
    rule("orders_in_production_has_maker", sql`${t.kind} <> 'print' or ${t.status} not in ('accepted','printing','ready','dispatched','delivered','completed') or ${t.makerId} is not null`),
  ],
);

/** Append-only history. Customers, makers and staff all read their timeline from here. */
export const orderEvents = pgTable(
  "order_events",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    actor: actorType("actor").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    fromStatus: orderStatus("from_status"),
    toStatus: orderStatus("to_status"),
    message: text("message").notNull(),
    customerVisible: boolean("customer_visible").notNull().default(true),
    /** The clock, not the start of the transaction, so steps written together keep their order. */
    createdAt: at("created_at").notNull().default(sql`clock_timestamp()`),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt), index("order_events_actor_idx").on(t.actorUserId)],
);

/** Who was asked to print an order, in what sequence, and what they said. */
export const assignments = pgTable(
  "assignments",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    makerId: uuid("maker_id").notNull().references(() => makers.id, { onDelete: "restrict" }),
    printerId: uuid("printer_id").notNull(),
    status: assignmentStatus("status").notNull().default("offered"),
    attempt: smallint("attempt").notNull(),
    distanceKm: doublePrecision("distance_km"),
    sliceId: uuid("slice_id").references(() => slices.id, { onDelete: "set null" }),
    earningsCents: cents("earnings_cents").notNull(),
    respondBy: at("respond_by").notNull(),
    respondedAt: at("responded_at"),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("assignments_one_live_per_order").on(t.orderId).where(sql`${t.status} in ('offered','accepted')`),
    uniqueIndex("assignments_attempt_uq").on(t.orderId, t.attempt),
    index("assignments_maker_idx").on(t.makerId, t.status),
    index("assignments_printer_idx").on(t.printerId),
    index("assignments_slice_idx").on(t.sliceId),
    index("assignments_deadline_idx").on(t.respondBy).where(sql`${t.status} = 'offered'`),
    foreignKey({ name: "assignments_printer_is_the_makers", columns: [t.printerId, t.makerId], foreignColumns: [printers.id, printers.makerId] }).onDelete("restrict"),
    rule("assignments_ck", sql`${t.attempt} > 0 and ${t.earningsCents} >= 0 and (${t.distanceKm} is null or (${t.distanceKm} >= 0 and ${t.distanceKm} < 'Infinity'))`),
    rule("assignments_answered", sql`(${t.status} = 'offered') = (${t.respondedAt} is null)`),
  ],
);

/* -------------------------------------------------------------------------- */
/* money                                                                      */
/* -------------------------------------------------------------------------- */

export const payments = pgTable(
  "payments",
  {
    id: id(),
    checkoutId: uuid("checkout_id").notNull().references(() => checkouts.id, { onDelete: "restrict" }),
    provider: paymentProvider("provider").notNull(),
    status: paymentStatus("status").notNull().default("pending"),
    amountCents: cents("amount_cents").notNull(),
    refundedCents: cents("refunded_cents").notNull().default(0),
    /** Stripe Checkout Session, then the PaymentIntent and Charge it produced. */
    sessionId: text("session_id").unique(),
    paymentIntentId: text("payment_intent_id").unique(),
    chargeId: text("charge_id").unique(),
    livemode: boolean("livemode").notNull().default(false),
    paidAt: at("paid_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("payments_checkout_idx").on(t.checkoutId),
    uniqueIndex("payments_one_success_per_checkout").on(t.checkoutId).where(sql`${t.status} in ('succeeded','partially_refunded','refunded')`),
    rule("payments_amount_ck", sql`${t.amountCents} > 0 and ${t.refundedCents} between 0 and ${t.amountCents}`),
    rule("payments_status_fits", sql`case ${t.status} when 'refunded' then ${t.refundedCents} = ${t.amountCents} when 'partially_refunded' then ${t.refundedCents} > 0 and ${t.refundedCents} < ${t.amountCents} else ${t.refundedCents} = 0 end`),
    rule("payments_paid_has_date", sql`${t.status} not in ('succeeded', 'partially_refunded', 'refunded') or (${t.paidAt} is not null and ${t.paymentIntentId} is not null)`),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "restrict" }),
    status: refundStatus("status").notNull().default("requested"),
    amountCents: cents("amount_cents").notNull(),
    reason: text("reason").notNull(),
    requestedBy: actorType("requested_by").notNull(),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decisionNote: text("decision_note"),
    providerRefundId: text("provider_refund_id").unique(),
    error: text("error"),
    /** How often Stripe has refused it or sent it back. It is part of the next request, which makes that a new one. */
    tries: smallint("tries").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("refunds_order_idx").on(t.orderId),
    index("refunds_payment_idx").on(t.paymentId),
    index("refunds_status_idx").on(t.status),
    index("refunds_decided_idx").on(t.decidedBy),
    uniqueIndex("refunds_one_open_per_order").on(t.orderId).where(sql`${t.status} in ('requested','approved','processing')`),
    rule("refunds_amount_ck", sql`${t.amountCents} > 0`),
  ],
);

/** What we owe a maker or designer for one order. */
export const transfers = pgTable(
  "transfers",
  {
    id: id(),
    orderId: uuid("order_id").notNull().unique().references(() => orders.id, { onDelete: "restrict" }),
    payeeUserId: uuid("payee_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    status: transferStatus("status").notNull().default("pending"),
    amountCents: cents("amount_cents").notNull(),
    commissionCents: cents("commission_cents").notNull(),
    provider: paymentProvider("provider").notNull(),
    providerTransferId: text("provider_transfer_id").unique(),
    /** What has reached them, less anything taken back. `amountCents` is what they should have; a job brings the two together. */
    sentCents: cents("sent_cents").notNull().default(0),
    /** Why they have to wait, in words they can read. */
    blockedReason: text("blocked_reason"),
    /** What went wrong last time, in Stripe's words. Only staff see it. */
    error: text("error"),
    /** How often Stripe has refused. It answers a repeated request with the old refusal, so this goes into the next one to make it new. */
    tries: smallint("tries").notNull().default(0),
    paidAt: at("paid_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("transfers_payee_idx").on(t.payeeUserId, t.createdAt),
    index("transfers_status_idx").on(t.status),
    rule("transfers_amount_ck", sql`${t.amountCents} >= 0 and ${t.commissionCents} >= 0 and ${t.sentCents} >= 0`),
    rule("transfers_paid_is_proven", sql`(${t.status} <> 'paid' and ${t.sentCents} = 0) or (${t.providerTransferId} is not null and ${t.paidAt} is not null)`),
  ],
);

/** Bank payouts, mirrored from Stripe so a failure is visible to the payee and to staff. */
export const payouts = pgTable(
  "payouts",
  {
    id: id(),
    payoutAccountId: uuid("payout_account_id").notNull().references(() => payoutAccounts.id, { onDelete: "restrict" }),
    providerPayoutId: text("provider_payout_id").notNull().unique(),
    amountCents: cents("amount_cents").notNull(),
    status: payoutStatus("status").notNull(),
    arrivalDate: day("arrival_date"),
    failureMessage: text("failure_message"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("payouts_account_idx").on(t.payoutAccountId, t.createdAt)],
);

export const disputes = pgTable(
  "disputes",
  {
    id: id(),
    paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "restrict" }),
    providerDisputeId: text("provider_dispute_id").notNull().unique(),
    /** In Stripe's words. They add new ones, and a message we refuse to store is one we never act on. */
    status: text("status").notNull(),
    reason: text("reason").notNull(),
    amountCents: cents("amount_cents").notNull(),
    evidenceDueBy: at("evidence_due_by"),
    /** After a lost dispute: whether staff still paid the maker or designer. */
    decision: text("decision").$type<"pay" | "withhold">(),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: at("decided_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("disputes_payment_idx").on(t.paymentId),
    index("disputes_decided_idx").on(t.decidedBy),
    rule("disputes_decision_ck", sql`num_nonnulls(${t.decision}, ${t.decidedAt}) = 0 or (${t.decision} in ('pay', 'withhold') and ${t.decidedAt} is not null)`),
  ],
);

/** Every provider event we accepted, keyed by its own id so a redelivery is a no-op. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: text("id").primaryKey(),
    provider: paymentProvider("provider").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    receivedAt: at("received_at").notNull().defaultNow(),
    processedAt: at("processed_at"),
    error: text("error"),
  },
  (t) => [index("webhook_events_open_idx").on(t.receivedAt).where(sql`${t.processedAt} is null`)],
);

/* -------------------------------------------------------------------------- */
/* design requests and projects                                               */
/* -------------------------------------------------------------------------- */

export const designRequests = pgTable(
  "design_requests",
  {
    id: id(),
    code: text("code").notNull().unique(),
    visitorId: text("visitor_id").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    accessTokenHash: text("access_token_hash").notNull(),
    /** Unknown until they hire somebody, have an account, or ask us to write. Asking for it earlier would only be in the way. */
    email: text("email"),
    name: text("name").notNull(),
    kind: requestKind("kind").notNull(),
    specialisationId: text("specialisation_id").notNull().references(() => specialisations.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    /* Fix or Replace */
    whatBroke: text("what_broke"),
    productModel: text("product_model"),
    measurements: text("measurements"),
    budgetCents: cents("budget_cents"),
    urgency: urgency("urgency").notNull().default("flexible"),
    status: requestStatus("status").notNull().default("open"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("design_requests_user_idx").on(t.userId, t.createdAt),
    index("design_requests_visitor_idx").on(t.visitorId),
    index("design_requests_spec_idx").on(t.specialisationId),
    index("design_requests_status_idx").on(t.status, t.createdAt),
    rule("design_requests_budget_ck", sql`${t.budgetCents} is null or ${t.budgetCents} > 0`),
  ],
);

export const designRequestFiles = pgTable(
  "design_request_files",
  {
    requestId: uuid("request_id").notNull().references(() => designRequests.id, { onDelete: "cascade" }),
    fileId: uuid("file_id").notNull().references(() => files.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.fileId] }), index("design_request_files_file_idx").on(t.fileId)],
);

/** Designers the customer chose to ask. Only they can read the brief. */
export const requestInvites = pgTable(
  "request_invites",
  {
    requestId: uuid("request_id").notNull().references(() => designRequests.id, { onDelete: "cascade" }),
    designerId: uuid("designer_id").notNull().references(() => designers.id, { onDelete: "cascade" }),
    declinedAt: at("declined_at"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.designerId] }), index("request_invites_designer_idx").on(t.designerId, t.createdAt)],
);

export const proposals = pgTable(
  "proposals",
  {
    id: id(),
    requestId: uuid("request_id").notNull().references(() => designRequests.id, { onDelete: "cascade" }),
    designerId: uuid("designer_id").notNull().references(() => designers.id, { onDelete: "cascade" }),
    status: proposalStatus("status").notNull().default("submitted"),
    priceCents: cents("price_cents").notNull(),
    deliveryDays: smallint("delivery_days").notNull(),
    scope: text("scope").notNull(),
    revisions: smallint("revisions").notNull().default(2),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("proposals_one_live").on(t.requestId, t.designerId).where(sql`${t.status} in ('submitted','accepted')`),
    uniqueIndex("proposals_one_accepted").on(t.requestId).where(sql`${t.status} = 'accepted'`),
    index("proposals_designer_idx").on(t.designerId, t.createdAt),
    index("proposals_request_idx").on(t.requestId),
    // What lets a project say "this quote, for this brief, by this designer" and have the database check it.
    unique("proposals_whose_uq").on(t.id, t.requestId, t.designerId),
    rule("proposals_ck", sql`${t.priceCents} >= 1000 and ${t.deliveryDays} between 1 and 365 and ${t.revisions} between 0 and 20`),
  ],
);

export const projects = pgTable(
  "projects",
  {
    id: id(),
    requestId: uuid("request_id").notNull().unique().references(() => designRequests.id, { onDelete: "restrict" }),
    proposalId: uuid("proposal_id").notNull().unique(),
    designerId: uuid("designer_id").notNull().references(() => designers.id, { onDelete: "restrict" }),
    stage: projectStage("stage").notNull().default("awaiting_payment"),
    revisionsUsed: smallint("revisions_used").notNull().default(0),
    dueOn: day("due_on"),
    approvedFileId: uuid("approved_file_id").references(() => files.id, { onDelete: "restrict" }),
    approvedAt: at("approved_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("projects_designer_idx").on(t.designerId, t.stage),
    index("projects_approved_file_idx").on(t.approvedFileId),
    foreignKey({ name: "projects_follow_the_quote", columns: [t.proposalId, t.requestId, t.designerId], foreignColumns: [proposals.id, proposals.requestId, proposals.designerId] }).onDelete("restrict"),
    rule("projects_revisions_ck", sql`${t.revisionsUsed} >= 0`),
    rule("projects_has_due_day", sql`${t.stage} in ('awaiting_payment', 'cancelled') or ${t.dueOn} is not null`),
    rule("projects_approved_ck", sql`${t.stage} not in ('approved','settled') or ${t.approvedAt} is not null`),
  ],
);

export const projectDeliveries = pgTable(
  "project_deliveries",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    version: smallint("version").notNull(),
    fileId: uuid("file_id").notNull().references(() => files.id, { onDelete: "restrict" }),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("project_deliveries_file_uq").on(t.projectId, t.fileId),
    index("project_deliveries_file_idx").on(t.fileId),
    rule("project_deliveries_version_ck", sql`${t.version} > 0`),
  ],
);

/* -------------------------------------------------------------------------- */
/* conversation                                                               */
/* -------------------------------------------------------------------------- */

/** A conversation about exactly one thing: an order with its maker, or a brief with one designer. */
export const threads = pgTable(
  "threads",
  {
    id: id(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
    makerId: uuid("maker_id").references(() => makers.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").references(() => designRequests.id, { onDelete: "cascade" }),
    designerId: uuid("designer_id").references(() => designers.id, { onDelete: "cascade" }),
    lastMessageAt: at("last_message_at"),
    customerReadAt: at("customer_read_at"),
    providerReadAt: at("provider_read_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("threads_order_maker_uq").on(t.orderId, t.makerId).where(sql`${t.orderId} is not null`),
    uniqueIndex("threads_request_designer_uq").on(t.requestId, t.designerId).where(sql`${t.requestId} is not null`),
    index("threads_maker_idx").on(t.makerId, t.lastMessageAt),
    index("threads_designer_idx").on(t.designerId, t.lastMessageAt),
    rule(
      "threads_shape",
      sql`(${t.orderId} is not null and ${t.makerId} is not null and ${t.requestId} is null and ${t.designerId} is null) or (${t.requestId} is not null and ${t.designerId} is not null and ${t.orderId} is null and ${t.makerId} is null)`,
    ),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    threadId: uuid("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    sender: actorType("sender").notNull(),
    senderUserId: uuid("sender_user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("messages_thread_idx").on(t.threadId, t.createdAt), index("messages_sender_idx").on(t.senderUserId)],
);

export const messageFiles = pgTable(
  "message_files",
  {
    messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
    fileId: uuid("file_id").notNull().references(() => files.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.fileId] }), index("message_files_file_idx").on(t.fileId)],
);

/* -------------------------------------------------------------------------- */
/* trust                                                                      */
/* -------------------------------------------------------------------------- */

/** One review per completed order. The unique order_id is what makes it verified. */
export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    orderId: uuid("order_id").notNull().unique().references(() => orders.id, { onDelete: "cascade" }),
    makerId: uuid("maker_id").references(() => makers.id, { onDelete: "cascade" }),
    designerId: uuid("designer_id").references(() => designers.id, { onDelete: "cascade" }),
    rating: smallint("rating").notNull(),
    body: text("body").notNull().default(""),
    authorName: text("author_name").notNull(),
    status: reviewStatus("status").notNull().default("published"),
    createdAt: createdAt(),
  },
  (t) => [
    index("reviews_maker_idx").on(t.makerId, t.createdAt),
    index("reviews_designer_idx").on(t.designerId, t.createdAt),
    rule("reviews_rating_ck", sql`${t.rating} between 1 and 5`),
    rule("reviews_one_subject", sql`(${t.makerId} is null) <> (${t.designerId} is null)`),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: id(),
    reviewId: uuid("review_id").references(() => reviews.id, { onDelete: "cascade" }),
    designId: uuid("design_id").references(() => designs.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    reporterUserId: uuid("reporter_user_id").references(() => users.id, { onDelete: "set null" }),
    status: reportStatus("status").notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [
    index("reports_status_idx").on(t.status, t.createdAt),
    index("reports_review_idx").on(t.reviewId),
    index("reports_design_idx").on(t.designId),
    index("reports_order_idx").on(t.orderId),
    index("reports_reporter_idx").on(t.reporterUserId),
    rule("reports_one_subject", sql`num_nonnulls(${t.reviewId}, ${t.designId}, ${t.orderId}) = 1`),
  ],
);

export const savedItems = pgTable(
  "saved_items",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Somebody without an account. It becomes theirs when they sign in. */
    visitorId: text("visitor_id"),
    designId: uuid("design_id").references(() => designs.id, { onDelete: "cascade" }),
    designerId: uuid("designer_id").references(() => designers.id, { onDelete: "cascade" }),
    printerId: uuid("printer_id").references(() => printers.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    // Once per person and thing. Every row has one owner and one thing, and the empty places count as equal.
    unique("saved_once_uq").on(t.userId, t.visitorId, t.designId, t.designerId, t.printerId).nullsNotDistinct(),
    index("saved_design_idx").on(t.designId),
    index("saved_designer_idx").on(t.designerId),
    index("saved_printer_idx").on(t.printerId),
    index("saved_visitor_idx").on(t.visitorId),
    rule("saved_one_owner", sql`num_nonnulls(${t.userId}, ${t.visitorId}) = 1`),
    rule("saved_one_subject", sql`num_nonnulls(${t.designId}, ${t.designerId}, ${t.printerId}) = 1`),
  ],
);

/* -------------------------------------------------------------------------- */
/* operations                                                                 */
/* -------------------------------------------------------------------------- */

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: jobStatus("status").notNull().default("queued"),
    /** Two live jobs with the same key collapse into one. */
    dedupeKey: text("dedupe_key"),
    runAt: at("run_at").notNull().defaultNow(),
    /** Nobody is waiting for it, so everything else goes first. */
    background: boolean("background").notNull().default(false),
    attempts: smallint("attempts").notNull().default(0),
    maxAttempts: smallint("max_attempts").notNull().default(5),
    lockedAt: at("locked_at"),
    lockedBy: text("locked_by"),
    lastError: text("last_error"),
    finishedAt: at("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("jobs_ready_idx").on(t.background, t.runAt).where(sql`${t.status} = 'queued'`),
    index("jobs_running_idx").on(t.lockedAt).where(sql`${t.status} = 'running'`),
    uniqueIndex("jobs_dedupe_uq").on(t.dedupeKey).where(sql`${t.status} in ('queued','running') and ${t.dedupeKey} is not null`),
    // A running job is taken back by the time it started, and an old one is tidied away by the time it ended. Without them it stays for ever.
    rule("jobs_status_has_its_time", sql`(${t.status} <> 'running' or ${t.lockedAt} is not null) and (${t.status} not in ('done', 'dead') or ${t.finishedAt} is not null)`),
    rule("jobs_tries_ck", sql`${t.attempts} >= 0 and ${t.maxAttempts} > 0`),
  ],
);

export const emails = pgTable(
  "emails",
  {
    id: id(),
    kind: text("kind").notNull(),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    textBody: text("text_body").notNull(),
    status: emailStatus("status").notNull().default("queued"),
    /** Sent to the provider as its idempotency key, and unique here. */
    dedupeKey: text("dedupe_key").notNull().unique(),
    providerId: text("provider_id").unique(),
    attempts: smallint("attempts").notNull().default(0),
    lastError: text("last_error"),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    sentAt: at("sent_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("emails_status_idx").on(t.status, t.createdAt),
    index("emails_order_idx").on(t.orderId),
    rule("emails_sent_has_date", sql`${t.status} not in ('sent', 'delivered') or ${t.sentAt} is not null`),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    href: text("href").notNull(),
    readAt: at("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

export const funnelEvents = pgTable(
  "funnel_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    visitorId: text("visitor_id").notNull(),
    event: text("event").notNull(),
    journey: text("journey").notNull(),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("funnel_events_idx").on(t.journey, t.event, t.createdAt), index("funnel_events_quote_idx").on(t.quoteId)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    target: text("target").notNull(),
    detail: text("detail").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_idx").on(t.createdAt), index("audit_log_actor_idx").on(t.actorUserId)],
);
