import { pool } from "./db";
import type { DnbComponents } from "./dnb/types";
import type { WebResearchFinding, WebResearchRedFlag } from "./webResearch/types";

export interface LeadDetail {
  id: string;
  created_at: Date;
  updated_at: Date;
  contact_full_name: string;
  contact_phone: string;
  contact_email: string;
  contact_role: string | null;
  company_name: string;
  registration_number: string;
  business_sector: string;
  annual_revenue_range: string | null;
  financing_type: string;
  requested_amount: number;
  financing_purpose: string | null;
  utm: Record<string, string>;
  is_repeat_inquiry: boolean;
  is_possible_duplicate: boolean;
  duplicate_of_lead_id: string | null;
  enrichment_status: string;
  risk_indicator: string | null;
  risk_red_flags: { code: string; description: string }[];
  status_id: string;
  status_key: string;
  status_label: string;
  assigned_agent_id: string | null;
  closed_reason: string | null;
  dnb_report_id: string | null;
  web_research_status: string;
  web_research_report_id: string | null;
  deleted_at: Date | null;
}

export interface DnbReportView {
  id: string;
  fetched_at: Date;
  call_status: string;
  components: DnbComponents;
  rank: string | null;
  score_current: number | null;
  max_credit: number | null;
  risk_indicator: string;
}

export interface WebResearchReportView {
  id: string;
  status: string;
  general_profile: string | null;
  notable_findings: WebResearchFinding[];
  red_flags: WebResearchRedFlag[];
  red_flag_count: number;
  error_message: string | null;
  created_at: Date;
}

export interface NoteView {
  id: string;
  note_text: string;
  author_name: string;
  created_at: Date;
}

export interface ActivityView {
  id: string;
  event_type: string;
  note: string | null;
  metadata: Record<string, unknown>;
  user_name: string | null;
  from_status_label: string | null;
  to_status_label: string | null;
  created_at: Date;
}

export async function getLeadDetail(leadId: string): Promise<LeadDetail | null> {
  const result = await pool.query<LeadDetail>(
    `select l.*, ls.key as status_key, ls.label_he as status_label
     from leads l join lead_statuses ls on ls.id = l.status_id
     where l.id = $1`,
    [leadId]
  );
  return result.rows[0] ?? null;
}

export async function getDnbReport(reportId: string): Promise<DnbReportView | null> {
  const result = await pool.query<{
    id: string;
    fetched_at: Date;
    call_status: string;
    raw_response: DnbComponents;
    rank: string | null;
    score_current: number | null;
    max_credit: number | null;
    risk_indicator: string;
  }>(`select id, fetched_at, call_status, raw_response, rank, score_current, max_credit, risk_indicator from dnb_reports where id = $1`, [reportId]);
  const row = result.rows[0];
  if (!row) return null;
  return { ...row, components: row.raw_response };
}

export async function getWebResearchReport(reportId: string): Promise<WebResearchReportView | null> {
  const result = await pool.query<{
    id: string;
    status: string;
    general_profile: string | null;
    notable_findings: { text: string; source_url: string | null }[];
    red_flags: { description: string; source_url: string | null }[];
    red_flag_count: number;
    error_message: string | null;
    created_at: Date;
  }>(
    `select id, status, general_profile, notable_findings, red_flags, red_flag_count, error_message, created_at
     from web_research_reports where id = $1`,
    [reportId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    general_profile: row.general_profile,
    notable_findings: row.notable_findings.map((f) => ({ text: f.text, sourceUrl: f.source_url })),
    red_flags: row.red_flags.map((f) => ({ description: f.description, sourceUrl: f.source_url })),
    red_flag_count: row.red_flag_count,
    error_message: row.error_message,
    created_at: row.created_at,
  };
}

export async function getPreviousLeadsForCompany(currentLeadId: string, companyId: string): Promise<{ id: string; created_at: Date; status_label: string }[]> {
  const result = await pool.query<{ id: string; created_at: Date; status_label: string }>(
    `select l.id, l.created_at, ls.label_he as status_label
     from leads l join lead_statuses ls on ls.id = l.status_id
     where l.company_id = $1 and l.id != $2
     order by l.created_at desc`,
    [companyId, currentLeadId]
  );
  return result.rows;
}

export async function getLeadCompanyId(leadId: string): Promise<string | null> {
  const result = await pool.query<{ company_id: string }>(`select company_id from leads where id = $1`, [leadId]);
  return result.rows[0]?.company_id ?? null;
}

export async function getNotes(leadId: string): Promise<NoteView[]> {
  const result = await pool.query<NoteView>(
    `select n.id, n.note_text, n.created_at, u.full_name as author_name
     from lead_notes n join users u on u.id = n.author_user_id
     where n.lead_id = $1
     order by n.created_at desc`,
    [leadId]
  );
  return result.rows;
}

export async function getActivityLog(leadId: string): Promise<ActivityView[]> {
  const result = await pool.query<ActivityView>(
    `select a.id, a.event_type, a.note, a.metadata, a.created_at,
            u.full_name as user_name,
            fs.label_he as from_status_label, ts.label_he as to_status_label
     from activity_log a
     left join users u on u.id = a.user_id
     left join lead_statuses fs on fs.id = a.from_status_id
     left join lead_statuses ts on ts.id = a.to_status_id
     where a.lead_id = $1
     order by a.created_at desc`,
    [leadId]
  );
  return result.rows;
}

export async function logReportViewed(leadId: string, userId: string, dnbReportId: string): Promise<void> {
  await pool.query(
    `insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, $2, 'report_viewed', $3)`,
    [leadId, userId, JSON.stringify({ dnb_report_id: dnbReportId })]
  );
}
