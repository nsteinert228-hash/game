// The CLI keeps DATABASE_URL in session mode for migrations. Only the runtime
// Prisma client uses Supavisor's transaction port on the same shared pooler.
export function transactionPoolUrl(raw: string | undefined): string | undefined {
  if (!raw || !URL.canParse(raw)) return undefined;
  const url = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname.endsWith(".pooler.supabase.com") ||
      !["", "5432", "6543"].includes(url.port)) return undefined;

  url.port = "6543";
  url.searchParams.set("pgbouncer", "true");
  if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", "1");
  return url.href;
}
