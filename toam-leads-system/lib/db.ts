import { Pool } from "pg";
import { config } from "./config";

// Thin, provider-agnostic data layer: raw pg against Postgres for now (dev / any
// Postgres host). Swapping to Supabase later is a matter of pointing DATABASE_URL
// at it (Supabase exposes a standard Postgres connection string) — this file is
// the only place that would need to change if that ever stops being true.
const globalForPool = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForPool.pgPool ??
  new Pool({
    connectionString: config.databaseUrl,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPool.pgPool = pool;
}
