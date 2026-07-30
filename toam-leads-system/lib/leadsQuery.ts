import { pool } from "./db";

export interface LeadsListFilters {
  q?: string;
  statusKey?: string;
  sector?: string;
  agentId?: string;
  risk?: string;
  dateFrom?: string;
  dateTo?: string;
  // Amount is now a free numeric field (client scope update v2.0) — range
  // filtering moved from the form (bucket dropdown) to here, the admin UI.
  amountMin?: number;
  amountMax?: number;
  sortBy?: "created_at" | "company_name" | "requested_amount" | "updated_at";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
  // Hard visibility restriction (not a user-facing filter) — set to the
  // current user's id when they can only see their own assigned leads
  // (role='agent' with lead_visibility='own'). Undefined = no restriction,
  // i.e. the caller can see everything (admin/ceo/manager, or an agent
  // explicitly granted 'all' visibility) — see lib/auth.ts canSeeAllLeads().
  restrictToAssignedAgentId?: string;
}

export interface LeadListRow {
  id: string;
  created_at: Date;
  updated_at: Date;
  company_name: string;
  registration_number: string;
  contact_full_name: string;
  contact_phone: string;
  business_sector: string;
  financing_type: string;
  requested_amount: number;
  risk_indicator: string | null;
  enrichment_status: string;
  status_key: string;
  status_label: string;
  is_closed: boolean;
  assigned_agent_name: string | null;
  is_spam: boolean;
}

const SORTABLE_COLUMNS: Record<string, string> = {
  created_at: "l.created_at",
  company_name: "l.company_name",
  requested_amount: "l.requested_amount",
  updated_at: "l.updated_at",
};

export async function queryLeads(filters: LeadsListFilters): Promise<{ rows: LeadListRow[]; total: number }> {
  const conditions: string[] = ["l.is_spam = false", "l.deleted_at is null"];
  const params: unknown[] = [];

  function addParam(value: unknown): string {
    params.push(value);
    return `$${params.length}`;
  }

  if (filters.q) {
    conditions.push(
      `to_tsvector('simple', coalesce(l.company_name,'') || ' ' || coalesce(l.contact_full_name,'') || ' ' || coalesce(l.contact_phone,'') || ' ' || l.registration_number) @@ to_tsquery('simple', ${addParam(toPrefixQuery(filters.q))})`
    );
  }
  if (filters.statusKey) conditions.push(`ls.key = ${addParam(filters.statusKey)}`);
  if (filters.sector) conditions.push(`l.business_sector = ${addParam(filters.sector)}`);
  if (filters.agentId) conditions.push(`l.assigned_agent_id = ${addParam(filters.agentId)}`);
  if (filters.risk) conditions.push(`l.risk_indicator = ${addParam(filters.risk)}`);
  if (filters.dateFrom) conditions.push(`l.created_at >= ${addParam(filters.dateFrom)}`);
  if (filters.dateTo) conditions.push(`l.created_at <= ${addParam(filters.dateTo)}`);
  if (filters.amountMin !== undefined) conditions.push(`l.requested_amount >= ${addParam(filters.amountMin)}`);
  if (filters.amountMax !== undefined) conditions.push(`l.requested_amount <= ${addParam(filters.amountMax)}`);
  // Not a user-facing filter — see LeadsListFilters comment. Always applied
  // regardless of what the caller passes as `agentId` above, so an
  // own-visibility agent can't widen their own view via a query param.
  if (filters.restrictToAssignedAgentId) conditions.push(`l.assigned_agent_id = ${addParam(filters.restrictToAssignedAgentId)}`);

  const whereClause = conditions.length ? `where ${conditions.join(" and ")}` : "";
  const sortColumn = SORTABLE_COLUMNS[filters.sortBy ?? "created_at"] ?? "l.created_at";
  const sortDir = filters.sortDir === "asc" ? "asc" : "desc";
  const pageSize = filters.pageSize ?? 50;
  const page = filters.page ?? 1;
  const offset = (page - 1) * pageSize;

  const countResult = await pool.query<{ count: string }>(
    `select count(*)::text as count
     from leads l
     join lead_statuses ls on ls.id = l.status_id
     ${whereClause}`,
    params
  );

  const rowsResult = await pool.query<LeadListRow>(
    `select l.id, l.created_at, l.updated_at, l.company_name, l.registration_number,
            l.contact_full_name, l.contact_phone, l.business_sector, l.financing_type,
            l.requested_amount, l.risk_indicator, l.enrichment_status, l.is_spam,
            ls.key as status_key, ls.label_he as status_label, ls.is_closed,
            u.full_name as assigned_agent_name
     from leads l
     join lead_statuses ls on ls.id = l.status_id
     left join users u on u.id = l.assigned_agent_id
     ${whereClause}
     order by ${sortColumn} ${sortDir}
     limit ${addParam(pageSize)} offset ${addParam(offset)}`,
    params
  );

  return { rows: rowsResult.rows, total: Number(countResult.rows[0].count) };
}

export async function countNewLeads(restrictToAssignedAgentId?: string): Promise<number> {
  const params: unknown[] = [];
  let restriction = "";
  if (restrictToAssignedAgentId) {
    params.push(restrictToAssignedAgentId);
    restriction = `and l.assigned_agent_id = $${params.length}`;
  }
  const result = await pool.query<{ count: string }>(
    `select count(*)::text as count from leads l join lead_statuses ls on ls.id = l.status_id
     where ls.key = 'new' and l.is_spam = false and l.deleted_at is null ${restriction}`,
    params
  );
  return Number(result.rows[0].count);
}

export async function listStatuses(): Promise<{ id: string; key: string; label_he: string; is_closed: boolean; requires_reason: boolean }[]> {
  const result = await pool.query<{ id: string; key: string; label_he: string; is_closed: boolean; requires_reason: boolean }>(
    `select id, key, label_he, is_closed, requires_reason from lead_statuses where is_active = true order by sort_order`
  );
  return result.rows;
}

export async function listAgents(): Promise<{ id: string; full_name: string }[]> {
  const result = await pool.query<{ id: string; full_name: string }>(
    `select id, full_name from users where is_active = true order by full_name`
  );
  return result.rows;
}

// Builds an AND-of-prefix-matches tsquery from free-text user input, e.g.
// "בוני הנג" -> "בוני:* & הנג:*" — supports "search as you type" partial
// words, verified against Hebrew tokenization in Phase 1 (hebrew_fts_verification.md).
function toPrefixQuery(input: string): string {
  const words = input
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[&|!():*]/g, "")) // strip tsquery special characters from user input
    .filter(Boolean);
  if (words.length === 0) return "";
  return words.map((w) => `${w}:*`).join(" & ");
}
