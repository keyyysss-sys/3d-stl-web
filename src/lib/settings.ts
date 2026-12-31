/** What no copy of the site can run without. `src/proxy.ts` asks this too, where nothing else can be loaded, so nothing is imported here. */
const ALWAYS = ["APP_URL", "AUTH_SECRET", "DATABASE_URL"];
const BUCKET = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"];

const ON_THIS_COMPUTER = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?:[:/]|$)/;
/** Everybody can read these in our code, and whoever knows the secret can sign in as anybody. The last two are for trying things out, so they may be used where nobody else comes. */
const PUBLIC = /^dev-only/, FOR_TRYING = /^(?:for-trying-the-site|browser-tests-only)/;

/** What is set, and must not be like that on the internet. */
function unsafeSettings({ APP_URL = "", AUTH_SECRET = "" }: Record<string, string | undefined>): string[] {
  const here = ON_THIS_COMPUTER.test(APP_URL);
  // Without HTTPS, anybody on the way can read passwords.
  return [...(APP_URL && !here && !APP_URL.startsWith("https://") ? ["APP_URL with https://"] : []), ...(PUBLIC.test(AUTH_SECRET) || (!here && FOR_TRYING.test(AUTH_SECRET)) ? ["AUTH_SECRET of your own"] : [])];
}

/** `keepsFiles` is false on hosts that throw away whatever is written to disk. There, uploads need a bucket. */
export function missingSettings(set: Record<string, string | undefined>, keepsFiles = true): string[] {
  const bucket = set.STORAGE_DRIVER === "s3";
  return [...ALWAYS.filter((k) => !set[k]), ...unsafeSettings(set), ...(bucket || keepsFiles ? [] : ["STORAGE_DRIVER=s3"]), ...(bucket || !keepsFiles ? BUCKET.filter((k) => !set[k]) : [])];
}
