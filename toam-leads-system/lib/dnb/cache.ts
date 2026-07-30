import { pool } from "../db";

export interface CachedReport {
  id: string;
  fetchedAt: Date;
  rank: string | null;
  scoreCurrent: number | null;
  maxCredit: number | null;
  riskIndicator: string;
  redFlags: unknown[];
  rawResponse: unknown;
}

/**
 * 30-day cache window (spec §5.5) — deliberately a query-time check, not a
 * stored flag, so a future policy change (e.g. shortening the window) takes
 * effect immediately without a data migration.
 */
export async function findFreshCachedReport(companyId: string): Promise<CachedReport | null> {
  const result = await pool.query<{
    id: string;
    fetched_at: Date;
    rank: string | null;
    score_current: number | null;
    max_credit: number | null;
    risk_indicator: string;
    red_flags: unknown[];
    raw_response: unknown;
  }>(
    `select id, fetched_at, rank, score_current, max_credit, risk_indicator, red_flags, raw_response
     from dnb_reports
     where company_id = $1 and fetched_at > now() - interval '30 days'
     order by fetched_at desc
     limit 1`,
    [companyId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    fetchedAt: row.fetched_at,
    rank: row.rank,
    scoreCurrent: row.score_current,
    maxCredit: row.max_credit,
    riskIndicator: row.risk_indicator,
    redFlags: row.red_flags,
    rawResponse: row.raw_response,
  };
}
