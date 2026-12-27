/** What no copy of the site can run without. `src/proxy.ts` asks this too, where nothing else can be loaded, so nothing is imported here. */
const ALWAYS = ["APP_URL", "AUTH_SECRET", "DATABASE_URL"];
const BUCKET = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"];

/** `keepsFiles` is false on hosts that throw away whatever is written to disk. There, uploads need a bucket. */
export function missingSettings(set: Record<string, string | undefined>, keepsFiles = true): string[] {
  const bucket = set.STORAGE_DRIVER === "s3";
  return [...ALWAYS.filter((k) => !set[k]), ...(bucket || keepsFiles ? [] : ["STORAGE_DRIVER=s3"]), ...(bucket || !keepsFiles ? BUCKET.filter((k) => !set[k]) : [])];
}
