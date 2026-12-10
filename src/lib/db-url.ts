/**
 * Supabase's transaction pooler (port 6543) cannot keep prepared statements between queries.
 * Prisma must be told with `pgbouncer=true`, or queries fail at random with
 * "prepared statement already exists". This adds the flag when the URL lacks it.
 */
export function poolerSafeUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const pooled = parsed.port === "6543" || parsed.hostname.endsWith(".pooler.supabase.com");
    if (!pooled || parsed.port === "5432" || parsed.searchParams.has("pgbouncer")) return url;
    parsed.searchParams.set("pgbouncer", "true");
    return parsed.toString();
  } catch {
    return url;
  }
}
