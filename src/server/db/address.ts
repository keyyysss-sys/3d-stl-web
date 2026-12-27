import { rootCertificates } from "node:tls";
import { SUPABASE_ROOTS } from "./supabase-roots";

/** Whether an address belongs to Supabase, for the database or for files. */
export const atSupabase = (address?: string) => !!address && URL.canParse(address) && /\.supabase\.(co|com)$/.test(new URL(address).hostname);

/**
 * How to connect to the address in DATABASE_URL. Supabase takes connections without encryption unless somebody forbids it, and
 * its certificate fails the usual check. People then switch the check off, and anybody in between can read along. So there we
 * always encrypt and always check, against Supabase's own roots. An address that names its own `sslrootcert` is left alone.
 */
export function connectTo(address: string): { connectionString: string; ssl?: { ca: string[] } } {
  if (!atSupabase(address)) return { connectionString: address };
  const url = new URL(address);
  if (url.searchParams.has("sslrootcert")) return { connectionString: address };
  // Whatever the address says about encryption would win over what is asked for here.
  for (const k of ["ssl", "sslmode", "uselibpqcompat"]) url.searchParams.delete(k);
  return { connectionString: url.toString(), ssl: { ca: [...rootCertificates, ...SUPABASE_ROOTS] } };
}
