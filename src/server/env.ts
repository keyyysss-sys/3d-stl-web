import { z } from "zod";
import { missingSettings } from "../lib/settings";

/**
 * Every setting the app reads, in one place. Optional integrations stay undefined
 * when their key is missing, and the UI says so instead of pretending they work.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().default("postgres://fettle:fettle@localhost:5432/fettle_dev"),
  /** Signs sessions, guest links and the offset that hides a maker's address. */
  AUTH_SECRET: z.string().min(32).default("dev-only-secret-change-me-in-production-000000"),

  /** How many proxies stand between the internet and the site: 1 for a load balancer, 2 for a CDN in front of one. */
  TRUSTED_PROXIES: z.coerce.number().int().min(1).default(1),
  /** A header in which the host itself writes the visitor's address. With it, TRUSTED_PROXIES is not used. */
  VISITOR_ADDRESS_HEADER: z.string().optional(),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default(".data/storage"),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default("ap-southeast-2"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(150),

  /** `simulated` moves no money, is labelled everywhere it appears, and is refused in production. */
  PAYMENTS: z.enum(["stripe", "simulated", "off"]).default("off"),
  STRIPE_SECRET_KEY: z.string().optional(),
  /** One signing secret per webhook destination, separated by commas. Stripe needs three; see docs/INTEGRATIONS.md. */
  STRIPE_WEBHOOK_SECRETS: z.string().default("").transform((v) => v.split(/[\s,]+/).filter(Boolean)),
  /** Points the SDK at stripe-mock in tests. */
  STRIPE_API_BASE: z.string().url().optional(),
  PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(5000).default(1000),

  RESEND_API_KEY: z.string().optional(),
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  EMAIL_FROM: z.string().default("Fettle <orders@example.com>"),
  /** A mailbox a person reads. Replies to our emails go here, and the help and privacy pages show it. */
  SUPPORT_EMAIL: z.email().optional(),

  AUSPOST_API_KEY: z.string().optional(),

  ORCA_BIN: z.string().default("/opt/orcaslicer/bin/orca-slicer"),
  ORCA_LIB_DIR: z.string().default("/opt/orcaslicer/lib/orca-runtime:/opt/orcaslicer/bin"),
  /** A job that has been running for 15 minutes counts as lost and starts again, so this stays well below that. */
  SLICE_TIMEOUT_SECONDS: z.coerce.number().int().positive().max(600).default(180),
  /** The most memory that reading or slicing one file may take. Times WORKER_CONCURRENCY, it has to fit in the machine. */
  FILE_MEMORY_MB: z.coerce.number().int().min(1000).default(2500),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),

  /** How long a maker has to answer an order before it moves on. */
  MAKER_RESPONSE_HOURS: z.coerce.number().positive().default(12),
  SHOW_DEMO: z.enum(["true", "false"]).default("false"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  // Empty strings in an .env file mean "not set".
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
  }
  const e = parsed.data;
  const building = process.env.NEXT_PHASE === "phase-production-build";
  if (e.NODE_ENV === "production" && !building) {
    const problems = missingSettings(raw).map((k) => `${k} must be set`);
    if (raw.AUTH_SECRET?.startsWith("dev-only")) problems.push("AUTH_SECRET must be a secret of your own");
    if (e.PAYMENTS === "simulated" && process.env.ALLOW_SIMULATED_PAYMENTS !== "local-only") problems.push("PAYMENTS=simulated is refused in production");
    if (e.PAYMENTS === "stripe" && (!e.STRIPE_SECRET_KEY || !e.STRIPE_WEBHOOK_SECRETS.length)) problems.push("PAYMENTS=stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRETS");
    // Where we write when a payment goes wrong. Without it nobody would hear.
    if (e.PAYMENTS === "stripe" && !e.SUPPORT_EMAIL) problems.push("PAYMENTS=stripe needs SUPPORT_EMAIL, a mailbox that somebody reads");
    if (problems.length) throw new Error(`Refusing to start:\n  ${problems.join("\n  ")}`);
  }
  cached = e;
  return e;
}

/** Tests change settings between cases. */
export function resetEnvForTests() {
  cached = undefined;
}
